import { z } from "zod";
import { getDb, schema } from "@/db";
import { ApiError, json, nowIso, readJson, route } from "@/lib/server/api";
import { createSession, publicUser, userCount } from "@/lib/server/auth";
import { hashPassword, newId } from "@/lib/server/crypto";
import { seedTaxYear } from "@/lib/server/seed";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { defaultTaxYears } from "@/lib/tax-defaults";
import { todayISO, yearOf } from "@/lib/finance/dates";

const body = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100),
  email: z.email("Enter a valid email address").trim().toLowerCase().max(200),
  password: z.string().min(10, "Use at least 10 characters").max(200),
});

/** Whether first-run setup is still open (no account exists yet). */
export const GET = route(async () => json({ needsSetup: (await userCount()) === 0 }));

/** Creates the single owner account. Closed for good once an account exists. */
export const POST = route(async (req) => {
  if ((await userCount()) > 0) throw new ApiError(403, "This app is already set up. Please sign in.");
  const input = body.parse(await readJson(req));
  const db = await getDb();
  const now = nowIso();
  const year = yearOf(todayISO());
  const user = {
    id: newId(),
    email: input.email,
    name: input.name,
    passwordHash: await hashPassword(input.password),
    currency: "MYR",
    settings: JSON.stringify({ ...DEFAULT_SETTINGS, taxYear: year }),
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(schema.users).values(user);
  for (const y of defaultTaxYears(year)) await seedTaxYear(user, y);
  await createSession(user);
  return json({ user: publicUser(user) }, 201);
});
