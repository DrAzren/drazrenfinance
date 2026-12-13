import "server-only";
import { mask, vaultGet, vaultGetJson } from "./vault";
import { appUrl } from "./env";

export const DEFAULT_AI_MODEL = "claude-opus-5-5";

export type AiConfig = { apiKey: string; source: "environment" | "settings"; model: string };

/** Resolves the Anthropic credentials: the server environment wins, then the key saved in Settings. */
export async function aiConfig(userId: string): Promise<AiConfig | null> {
  const model = process.env.AI_MODEL?.trim() || DEFAULT_AI_MODEL;
  const env = process.env.ANTHROPIC_API_KEY?.trim();
  if (env) return { apiKey: env, source: "environment", model };
  const saved = await vaultGet(userId, "anthropic_api_key");
  if (saved) return { apiKey: saved, source: "settings", model };
  return null;
}

export type GoogleConfig = { clientId: string; clientSecret: string; source: "environment" | "settings" };

export async function googleConfig(userId: string): Promise<GoogleConfig | null> {
  const envId = process.env.GOOGLE_CLIENT_ID?.trim();
  const envSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (envId && envSecret) return { clientId: envId, clientSecret: envSecret, source: "environment" };
  const [id, secret] = await Promise.all([vaultGet(userId, "google_client_id"), vaultGet(userId, "google_client_secret")]);
  if (id && secret) return { clientId: id, clientSecret: secret, source: "settings" };
  return null;
}

export type GoogleAccount = { email: string; name: string; connectedAt: string };

export type IntegrationStatus = {
  ai: { configured: boolean; source: "environment" | "settings" | null; keyHint: string | null; model: string };
  drive: {
    /** OAuth client credentials are present */
    configured: boolean;
    source: "environment" | "settings" | null;
    clientIdHint: string | null;
    /** A Google account has granted access */
    connected: boolean;
    account: GoogleAccount | null;
    redirectUri: string;
  };
};

/** Safe-to-display integration state. Never includes a secret. */
export async function integrationStatus(userId: string, req?: Request): Promise<IntegrationStatus> {
  const [ai, google, refresh, account] = await Promise.all([
    aiConfig(userId),
    googleConfig(userId),
    vaultGet(userId, "google_refresh_token"),
    vaultGetJson<GoogleAccount>(userId, "google_account"),
  ]);
  return {
    ai: {
      configured: Boolean(ai),
      source: ai?.source ?? null,
      keyHint: ai ? mask(ai.apiKey) : null,
      model: ai?.model ?? (process.env.AI_MODEL?.trim() || DEFAULT_AI_MODEL),
    },
    drive: {
      configured: Boolean(google),
      source: google?.source ?? null,
      clientIdHint: google ? `${google.clientId.slice(0, 12)}…` : null,
      connected: Boolean(google && refresh),
      account: google && refresh ? account : null,
      redirectUri: `${appUrl(req)}/api/drive/callback`,
    },
  };
}
