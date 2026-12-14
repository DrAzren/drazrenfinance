import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, readJson, route } from "@/lib/server/api";
import { checkLoginThrottle, clearLoginThrottle, createSession, publicUser, recordLoginFailure } from "@/lib/server/auth";
import { hashPassword, verifyPassword } from "@/lib/server/crypto";

const body = z.object({
  email: z.string().trim().toLowerCase().max(200),
  password: z.string().max(200),
});

export const POST = route(async (req) => {
  const input = body.parse(await readJson(req));
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${input.email}|${ip}`;
  checkLoginThrottle(key);

  const db = await getDb();
  const user = await db.query.users.findFirst({ where: eq(schema.users.email, input.email) });
  // Always spend the hashing time so response timing does not reveal whether the email exists.
  const ok = user ? await verifyPassword(input.password, user.passwordHash) : (await hashPassword(input.password), false);
  if (!user || !ok) {
    recordLoginFailure(key);
    throw new ApiError(401, "Incorrect email or password");
  }
  clearLoginThrottle(key);
  await createSession(user);
  return json({ user: publicUser(user) });
});
