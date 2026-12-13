import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const user = await requireUser();
  const db = await getDb();
  await db.delete(schema.aiInsights).where(and(eq(schema.aiInsights.userId, user.id), eq(schema.aiInsights.id, id)));
  return json({ ok: true });
});
