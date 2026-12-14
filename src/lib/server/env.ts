import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/** Directory holding the database, receipt files and the generated app secret. */
export function dataDir(): string {
  // The data directory is a runtime location, not something to bundle with the server.
  const dir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || "./data");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

let cachedSecret: Buffer | null = null;

/**
 * 32-byte master key used to sign sessions and encrypt stored credentials.
 * Taken from APP_SECRET, otherwise generated once and persisted (mode 0600) in DATA_DIR.
 */
export function appSecret(): Buffer {
  if (cachedSecret) return cachedSecret;
  let raw = process.env.APP_SECRET?.trim();
  if (!raw) {
    const file = path.join(dataDir(), ".app-secret");
    if (fs.existsSync(file)) {
      raw = fs.readFileSync(file, "utf8").trim();
    } else {
      raw = crypto.randomBytes(48).toString("base64");
      fs.writeFileSync(file, raw, { mode: 0o600 });
    }
  }
  if (raw.length < 32) throw new Error("APP_SECRET must be at least 32 characters long.");
  cachedSecret = crypto.createHash("sha256").update(raw).digest();
  return cachedSecret;
}

/** Derive a purpose-specific key so the session key and the encryption key are never the same bytes. */
export function derivedKey(purpose: string): Buffer {
  return crypto.createHmac("sha256", appSecret()).update(purpose).digest();
}

function trimSlashes(s: string): string {
  let out = s;
  while (out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

export function appUrl(req?: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return trimSlashes(configured);
  if (req) {
    const url = new URL(req.url);
    const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
    return `${proto}://${host}`;
  }
  return "http://localhost:3000";
}
