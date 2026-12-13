import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, nowIso, readJson, route } from "@/lib/server/api";
import { createSession, requireUser } from "@/lib/server/auth";
import { hashPassword, verifyPassword } from "@/lib/server/crypto";

const body = z.object({
  currentPassword: z.string().max(200),
  newPassword: z.string().min(10, "Use at least 10 characters").max(200),
});

/** Changes the password. Every other signed-in session is invalidated; this one is renewed. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const input = body.parse(await readJson(req));
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) throw new ApiError(400, "Current password is incorrect");
  const passwordHash = await hashPassword(input.newPassword);
  const db = await getDb();
  await db.update(schema.users).set({ passwordHash, updatedAt: nowIso() }).where(eq(schema.users.id, user.id));
  await createSession({ ...user, passwordHash });
  return json({ ok: true });
});
