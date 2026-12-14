import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

export const GET = route(async () => {
  const user = await requireUser();
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.aiConversations)
    .where(eq(schema.aiConversations.userId, user.id))
    .orderBy(desc(schema.aiConversations.updatedAt))
    .limit(60);
  return json(rows);
});
