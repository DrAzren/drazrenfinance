import "server-only";
import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { derivedKey } from "./env";
import { ApiError } from "./api";

const COOKIE = "daf_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

/** Short fingerprint of the password hash — changing the password invalidates old sessions. */
function passwordVersion(user: Pick<User, "passwordHash">): string {
  return crypto.createHash("sha256").update(user.passwordHash).digest("base64url").slice(0, 12);
}

/**
 * The cookie is marked Secure whenever the app is reached over HTTPS (per APP_URL, or the proxy's
 * forwarded protocol). Over plain HTTP — localhost or a home network — a Secure cookie would never
 * be sent back, so sign-in could not work at all.
 */
async function servedOverHttps(): Promise<boolean> {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.toLowerCase().startsWith("https://");
  const forwarded = (await headers()).get("x-forwarded-proto") ?? "";
  return forwarded.split(",")[0].trim().toLowerCase() === "https";
}

export async function createSession(user: User) {
  const token = await new SignJWT({ pv: passwordVersion(user) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(derivedKey("session-signing"));
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await servedOverHttps(),
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

/** Returns the signed-in user, or null. */
export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, derivedKey("session-signing"), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    const db = await getDb();
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, payload.sub) });
    if (!user || payload.pv !== passwordVersion(user)) return null;
    return user;
  } catch {
    return null;
  }
}

/** For API routes: the signed-in user or a 401. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "Please sign in to continue", "unauthenticated");
  return user;
}

export async function userCount(): Promise<number> {
  const db = await getDb();
  return db.$count(schema.users);
}

// Simple in-memory throttle for sign-in attempts (per email + IP).
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export function checkLoginThrottle(key: string) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) {
    const mins = Math.ceil((entry.resetAt - now) / 60000);
    throw new ApiError(429, `Too many sign-in attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
  }
}

export function recordLoginFailure(key: string) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count += 1;
}

export function clearLoginThrottle(key: string) {
  attempts.delete(key);
}

export function publicUser(user: User) {
  return { id: user.id, email: user.email, name: user.name, currency: user.currency };
}
