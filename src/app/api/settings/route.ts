import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, nowIso, readJson, route } from "@/lib/server/api";
import { publicUser, requireUser } from "@/lib/server/auth";
import { parseSettings } from "@/lib/settings";
import { integrationStatus } from "@/lib/server/integrations";
import { vaultDelete, vaultSet } from "@/lib/server/vault";

const notificationPrefs = z
  .object({
    bills: z.boolean(),
    annual: z.boolean(),
    renewals: z.boolean(),
    budgets: z.boolean(),
    unusual: z.boolean(),
    monthlyReview: z.boolean(),
    missingReceipts: z.boolean(),
    tax: z.boolean(),
    goals: z.boolean(),
    browser: z.boolean(),
    billLeadDays: z.number().int().min(0).max(60),
    renewalLeadDays: z.number().int().min(0).max(60),
    annualLeadDays: z.number().int().min(0).max(120),
    missingReceiptMin: z.number().min(0).max(1_000_000),
  })
  .partial();

const body = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.email().trim().toLowerCase().max(200).optional(),
  settings: z
    .object({
      theme: z.enum(["dark", "light"]),
      otherSavings: z.number().min(0).max(1_000_000_000),
      emergencyFundMonths: z.number().min(1).max(36),
      taxYear: z.number().int().min(2000).max(2100),
      taxChecklist: z.record(z.string().regex(/^\d{4}$/), z.array(z.string().max(40)).max(40)),
      notifications: notificationPrefs,
    })
    .partial()
    .optional(),
});

export const PATCH = route(async (req) => {
  const user = await requireUser();
  const input = body.parse(await readJson(req));
  const current = parseSettings(user.settings);
  const settings = {
    ...current,
    ...(input.settings ?? {}),
    notifications: { ...current.notifications, ...(input.settings?.notifications ?? {}) },
  };
  const db = await getDb();
  const next = {
    name: input.name ?? user.name,
    email: input.email ?? user.email,
    settings: JSON.stringify(settings),
    updatedAt: nowIso(),
  };
  try {
    await db.update(schema.users).set(next).where(eq(schema.users.id, user.id));
  } catch {
    throw new ApiError(409, "That email address is already in use.");
  }
  return json({ user: publicUser({ ...user, ...next }), settings });
});

const credentials = z.object({
  anthropicApiKey: z.string().trim().min(20, "That does not look like an API key").max(400).optional(),
  googleClientId: z.string().trim().min(10).max(400).optional(),
  googleClientSecret: z.string().trim().min(6).max(400).optional(),
});

/** Saves integration credentials. Secrets are encrypted at rest and never sent back to the browser. */
export const PUT = route(async (req) => {
  const user = await requireUser();
  const input = credentials.parse(await readJson(req));
  if (input.anthropicApiKey) await vaultSet(user.id, "anthropic_api_key", input.anthropicApiKey);
  if (input.googleClientId || input.googleClientSecret) {
    if (!input.googleClientId || !input.googleClientSecret) throw new ApiError(400, "Enter both the Google client ID and the client secret");
    await vaultSet(user.id, "google_client_id", input.googleClientId);
    await vaultSet(user.id, "google_client_secret", input.googleClientSecret);
    // New client credentials invalidate any previous grant.
    await vaultDelete(user.id, "google_refresh_token");
    await vaultDelete(user.id, "google_account");
    await vaultDelete(user.id, "drive_folders");
  }
  return json(await integrationStatus(user.id, req));
});

const removal = z.object({ which: z.enum(["anthropic", "google"]) });

export const DELETE = route(async (req) => {
  const user = await requireUser();
  const { which } = removal.parse(await readJson(req));
  if (which === "anthropic") {
    await vaultDelete(user.id, "anthropic_api_key");
  } else {
    for (const key of ["google_client_id", "google_client_secret", "google_refresh_token", "google_account", "drive_folders"] as const) {
      await vaultDelete(user.id, key);
    }
  }
  return json(await integrationStatus(user.id, req));
});
