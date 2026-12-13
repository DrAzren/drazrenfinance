import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { decrypt, encrypt } from "./crypto";
import { nowIso } from "./api";

/** Keys stored in the server-side vault. Secret keys are encrypted at rest and never returned to the browser. */
export type VaultKey =
  | "anthropic_api_key"
  | "google_client_id"
  | "google_client_secret"
  | "google_refresh_token"
  | "google_account"
  | "drive_folders"
  | "oauth_state";

const SECRET_KEYS: VaultKey[] = ["anthropic_api_key", "google_client_secret", "google_refresh_token"];

export async function vaultGet(userId: string, key: VaultKey): Promise<string | null> {
  const db = await getDb();
  const row = await db.query.vault.findFirst({
    where: and(eq(schema.vault.userId, userId), eq(schema.vault.key, key)),
  });
  if (!row) return null;
  if (!row.encrypted) return row.value;
  try {
    return decrypt(row.value);
  } catch {
    // The app secret changed — the stored credential can no longer be read.
    return null;
  }
}

export async function vaultSet(userId: string, key: VaultKey, value: string) {
  const db = await getDb();
  const encrypted = SECRET_KEYS.includes(key);
  const stored = encrypted ? encrypt(value) : value;
  await db
    .insert(schema.vault)
    .values({ userId, key, value: stored, encrypted, updatedAt: nowIso() })
    .onConflictDoUpdate({
      target: [schema.vault.userId, schema.vault.key],
      set: { value: stored, encrypted, updatedAt: nowIso() },
    });
}

export async function vaultDelete(userId: string, key: VaultKey) {
  const db = await getDb();
  await db.delete(schema.vault).where(and(eq(schema.vault.userId, userId), eq(schema.vault.key, key)));
}

export async function vaultGetJson<T>(userId: string, key: VaultKey): Promise<T | null> {
  const raw = await vaultGet(userId, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Mask a secret for display, e.g. "sk-ant-…a1b2". */
export function mask(secret: string): string {
  if (secret.length <= 8) return "••••";
  return `${secret.slice(0, 7)}…${secret.slice(-4)}`;
}
