import { z } from "zod";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { json, nowIso, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

const body = z.object({
  action: z.enum(["read", "dismiss"]),
  /** Omit to apply to every notification */
  ids: z.array(z.string().max(64)).max(500).optional(),
});

export const PATCH = route(async (req) => {
  const user = await requireUser();
  const { action, ids } = body.parse(await readJson(req));
  const db = await getDb();
  const now = nowIso();
  const mine = eq(schema.notifications.userId, user.id);
  const scope = ids?.length ? and(mine, inArray(schema.notifications.id, ids)) : mine;
  if (action === "read") {
    await db
      .update(schema.notifications)
      .set({ readAt: now, updatedAt: now })
      .where(and(scope, isNull(schema.notifications.readAt)));
  } else {
    // Dismissed notifications are kept (hidden) so the same event is not raised again.
    await db.update(schema.notifications).set({ dismissedAt: now, readAt: now, updatedAt: now }).where(scope);
  }
  return json({ ok: true });
});
