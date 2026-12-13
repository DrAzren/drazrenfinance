import "server-only";
import crypto from "node:crypto";
import { MONTHS_LONG } from "@/lib/finance/dates";
import { ApiError } from "./api";
import { appUrl } from "./env";
import { googleConfig, type GoogleAccount } from "./integrations";
import { vaultDelete, vaultGet, vaultGetJson, vaultSet } from "./vault";

/**
 * Google Drive integration.
 *
 * - OAuth 2.0 authorization-code flow, performed entirely on the server. The browser never
 *   sees the client secret, the refresh token or an access token.
 * - Scope `drive.file`: the app can only see and manage files and folders it created itself,
 *   never the rest of the user's Drive.
 * - A receipt is reported as uploaded only after Drive returns the new file's id.
 */

export const DRIVE_ROOT = "DR AZREN FINANCE";
export const DRIVE_TAX_FOLDER = "TAX DOCUMENTS";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function redirectUri(req?: Request): string {
  return `${appUrl(req)}/api/drive/callback`;
}

/** Starts the consent flow: stores a one-time state value and returns Google's authorisation URL. */
export async function driveAuthUrl(userId: string, req: Request): Promise<string> {
  const config = await googleConfig(userId);
  if (!config) throw new ApiError(400, "Add your Google OAuth client ID and secret in Settings first.", "drive_not_configured");
  const state = crypto.randomBytes(24).toString("base64url");
  await vaultSet(userId, "oauth_state", JSON.stringify({ state, createdAt: Date.now() }));
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  } catch {
    throw new ApiError(502, "Could not reach Google. Check the server's internet connection.", "drive_unreachable");
  }
  const payload = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok && !payload.error) payload.error = `http_${res.status}`;
  return payload;
}

/** Completes the consent flow. Throws unless Google returned a usable refresh token for the expected state. */
export async function completeDriveAuth(userId: string, req: Request, code: string, state: string): Promise<GoogleAccount> {
  const config = await googleConfig(userId);
  if (!config) throw new ApiError(400, "Google OAuth credentials are not configured.", "drive_not_configured");
  const saved = await vaultGetJson<{ state: string; createdAt: number }>(userId, "oauth_state");
  await vaultDelete(userId, "oauth_state");
  const fresh = saved && Date.now() - saved.createdAt < 15 * 60_000;
  const matches =
    saved && saved.state.length === state.length && crypto.timingSafeEqual(Buffer.from(saved.state), Buffer.from(state));
  if (!fresh || !matches) throw new ApiError(400, "The Google sign-in session expired or did not match. Please try connecting again.");

  const token = await tokenRequest({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri(req),
    grant_type: "authorization_code",
  });
  if (token.error || !token.access_token) {
    throw new ApiError(400, `Google rejected the sign-in (${token.error_description || token.error || "no token returned"}).`);
  }
  if (!token.refresh_token) {
    throw new ApiError(400, "Google did not return a refresh token. Remove this app's access in your Google Account and connect again.");
  }
  if (token.scope && !token.scope.split(" ").includes(SCOPE)) {
    throw new ApiError(400, "Google Drive permission was not granted. Please allow access to files created by this app.");
  }
  await vaultSet(userId, "google_refresh_token", token.refresh_token);
  cacheToken(userId, token.access_token, token.expires_in);
  await vaultDelete(userId, "drive_folders");

  let account: GoogleAccount = { email: "", name: "", connectedAt: new Date().toISOString() };
  try {
    const about = await driveFetch(userId, `${API}/about?fields=user(displayName,emailAddress)`);
    const info = (await about.json()) as { user?: { displayName?: string; emailAddress?: string } };
    account = { ...account, email: info.user?.emailAddress ?? "", name: info.user?.displayName ?? "" };
  } catch {
    // The grant itself succeeded; the account label is cosmetic.
  }
  await vaultSet(userId, "google_account", JSON.stringify(account));
  return account;
}

const tokenCache: Map<string, { token: string; expires: number }> =
  ((globalThis as Record<string, unknown>).__daf_drive_tokens as Map<string, { token: string; expires: number }>) ??
  ((globalThis as Record<string, unknown>).__daf_drive_tokens = new Map());

function cacheToken(userId: string, token: string, expiresIn?: number) {
  tokenCache.set(userId, { token, expires: Date.now() + Math.max(60, (expiresIn ?? 3600) - 120) * 1000 });
}

export async function isDriveConnected(userId: string): Promise<boolean> {
  const [config, refresh] = await Promise.all([googleConfig(userId), vaultGet(userId, "google_refresh_token")]);
  return Boolean(config && refresh);
}

async function accessToken(userId: string, force = false): Promise<string> {
  const cached = tokenCache.get(userId);
  if (!force && cached && cached.expires > Date.now()) return cached.token;
  const [config, refresh] = await Promise.all([googleConfig(userId), vaultGet(userId, "google_refresh_token")]);
  if (!config || !refresh) throw new ApiError(400, "Google Drive is not connected.", "drive_not_connected");
  const token = await tokenRequest({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refresh, grant_type: "refresh_token" });
  if (token.error === "invalid_grant") {
    // Access was revoked or expired at Google: forget the grant so the UI asks to reconnect.
    await disconnectDrive(userId, { revoke: false });
    throw new ApiError(401, "Google Drive access was revoked or has expired. Reconnect Google Drive in Settings.", "drive_reauth");
  }
  if (token.error || !token.access_token) {
    throw new ApiError(502, `Google did not issue an access token (${token.error_description || token.error || "unknown error"}).`);
  }
  cacheToken(userId, token.access_token, token.expires_in);
  return token.access_token;
}

/** Authenticated Drive request with one retry on an expired access token. Throws ApiError on any failure. */
async function driveFetch(userId: string, url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken(userId, attempt > 0);
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } });
    } catch {
      throw new ApiError(502, "Could not reach Google Drive. Check the server's internet connection.", "drive_unreachable");
    }
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok) {
      const detail = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new ApiError(res.status === 404 ? 404 : 502, `Google Drive: ${detail?.error?.message ?? `request failed (${res.status})`}`, "drive_error");
    }
    return res;
  }
  throw new ApiError(502, "Google Drive rejected the request.", "drive_error");
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findOrCreateFolder(userId: string, name: string, parentId: string | null): Promise<string> {
  const q = [`name = '${escapeQuery(name)}'`, `mimeType = '${FOLDER_MIME}'`, "trashed = false", `'${parentId ?? "root"}' in parents`].join(" and ");
  const found = await driveFetch(userId, `${API}/files?${new URLSearchParams({ q, fields: "files(id,name)", pageSize: "1", spaces: "drive" })}`);
  const list = (await found.json()) as { files?: { id: string }[] };
  if (list.files?.[0]?.id) return list.files[0].id;
  const created = await driveFetch(userId, `${API}/files?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) }),
  });
  const folder = (await created.json()) as { id?: string };
  if (!folder.id) throw new ApiError(502, "Google Drive did not return the new folder.", "drive_error");
  return folder.id;
}

type FolderCache = Record<string, string>;

/** Resolves (creating as needed) a folder path such as ["2026", "March"] under the app's root folder. */
async function ensurePath(userId: string, segments: string[], useCache = true): Promise<string> {
  const cache: FolderCache = (useCache && (await vaultGetJson<FolderCache>(userId, "drive_folders"))) || {};
  let parent: string | null = null;
  let key = "";
  let dirty = false;
  for (const segment of [DRIVE_ROOT, ...segments]) {
    key = key ? `${key}/${segment}` : segment;
    let id: string | undefined = cache[key];
    if (!id) {
      id = await findOrCreateFolder(userId, segment, parent);
      cache[key] = id;
      dirty = true;
    }
    parent = id;
  }
  if (dirty || !useCache) await vaultSet(userId, "drive_folders", JSON.stringify(cache));
  return parent!;
}

export function driveFolderSegments(opts: { year: number; month: number; isTaxDocument: boolean }): string[] {
  return opts.isTaxDocument ? [DRIVE_TAX_FOLDER] : [String(opts.year), MONTHS_LONG[opts.month - 1]];
}

/** Creates the standard folder tree: root, the given year with its twelve months, and TAX DOCUMENTS. */
export async function ensureDriveStructure(userId: string, year: number): Promise<void> {
  await ensurePath(userId, [DRIVE_TAX_FOLDER]);
  await ensurePath(userId, [String(year)]);
  for (const month of MONTHS_LONG) await ensurePath(userId, [String(year), month]);
}

export type DriveUpload = { fileId: string; webViewLink: string | null; folderPath: string };

/**
 * Uploads a file into DR AZREN FINANCE/<year>/<Month> (or TAX DOCUMENTS).
 * Resolves only when Drive has confirmed the upload by returning the file id.
 */
export async function uploadToDrive(
  userId: string,
  file: { name: string; mimeType: string; data: Buffer; year: number; month: number; isTaxDocument: boolean },
): Promise<DriveUpload> {
  const segments = driveFolderSegments(file);
  const attempt = async (useCache: boolean): Promise<DriveUpload> => {
    const parent = await ensurePath(userId, segments, useCache);
    const boundary = `daf${crypto.randomBytes(12).toString("hex")}`;
    const meta = JSON.stringify({ name: file.name, parents: [parent] });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${file.mimeType}\r\n\r\n`),
      file.data,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const res = await driveFetch(userId, `${UPLOAD_API}/files?uploadType=multipart&fields=id,webViewLink`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    const created = (await res.json()) as { id?: string; webViewLink?: string };
    if (!created.id) throw new ApiError(502, "Google Drive did not confirm the upload.", "drive_error");
    return { fileId: created.id, webViewLink: created.webViewLink ?? null, folderPath: [DRIVE_ROOT, ...segments].join("/") };
  };
  try {
    return await attempt(true);
  } catch (err) {
    // A cached folder may have been deleted in Drive — rebuild the path once and retry.
    if (err instanceof ApiError && err.status === 404) return attempt(false);
    throw err;
  }
}

/** Moves an uploaded file to the folder for a new filing period. */
export async function moveInDrive(
  userId: string,
  fileId: string,
  to: { year: number; month: number; isTaxDocument: boolean },
): Promise<{ folderPath: string }> {
  const segments = driveFolderSegments(to);
  const parent = await ensurePath(userId, segments);
  const current = await driveFetch(userId, `${API}/files/${encodeURIComponent(fileId)}?fields=parents`);
  const info = (await current.json()) as { parents?: string[] };
  const params = new URLSearchParams({ addParents: parent, fields: "id" });
  if (info.parents?.length) params.set("removeParents", info.parents.join(","));
  await driveFetch(userId, `${API}/files/${encodeURIComponent(fileId)}?${params}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
  return { folderPath: [DRIVE_ROOT, ...segments].join("/") };
}

/** Moves a file to the Drive bin (recoverable for 30 days). */
export async function trashInDrive(userId: string, fileId: string): Promise<void> {
  await driveFetch(userId, `${API}/files/${encodeURIComponent(fileId)}?fields=id`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  });
}

/** Forgets the Google grant. Files already in Drive are left untouched. */
export async function disconnectDrive(userId: string, opts: { revoke: boolean } = { revoke: true }): Promise<void> {
  if (opts.revoke) {
    const refresh = await vaultGet(userId, "google_refresh_token");
    if (refresh) {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: refresh }),
      }).catch(() => undefined);
    }
  }
  tokenCache.delete(userId);
  for (const key of ["google_refresh_token", "google_account", "drive_folders", "oauth_state"] as const) await vaultDelete(userId, key);
}
