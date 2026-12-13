import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

type Params = { id: string };

export const GET = route<Params>(async (_req, { id }) => {
  const user = await requireUser();
  const db = await getDb();
  const conversation = await db.query.aiConversations.findFirst({
    where: and(eq(schema.aiConversations.id, id), eq(schema.aiConversations.userId, user.id)),
  });
  if (!conversation) throw new ApiError(404, "Conversation not found");
  const messages = await db
    .select()
    .from(schema.aiMessages)
    .where(and(eq(schema.aiMessages.userId, user.id), eq(schema.aiMessages.conversationId, id)))
    .orderBy(asc(schema.aiMessages.createdAt));
  return json({ conversation, messages });
});

export const DELETE = route<Params>(async (_req, { id }) => {
  const user = await requireUser();
  const db = await getDb();
  await db.delete(schema.aiMessages).where(and(eq(schema.aiMessages.userId, user.id), eq(schema.aiMessages.conversationId, id)));
  await db.delete(schema.aiConversations).where(and(eq(schema.aiConversations.userId, user.id), eq(schema.aiConversations.id, id)));
  return json({ ok: true });
});
