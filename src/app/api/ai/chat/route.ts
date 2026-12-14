import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, nowIso, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { aiErrorMessage, getAi, streamAdvisor, type ChatTurn } from "@/lib/server/ai";
import { newId } from "@/lib/server/crypto";
import { loadDataset } from "@/lib/server/dataset";
import { ndjsonStream } from "@/lib/server/ndjson";
import { todayISO } from "@/lib/finance/dates";

export const maxDuration = 300;

const body = z.object({
  conversationId: z.string().uuid().nullish(),
  message: z.string().trim().min(1, "Type a question first").max(6000),
});

/** Keeps the history valid for the API: alternating roles, starting with the user. */
function normalise(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    if (!t.content.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${t.content}`;
    else out.push({ ...t });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export const POST = route(async (req) => {
  const user = await requireUser();
  const input = body.parse(await readJson(req));
  await getAi(user.id); // fail fast with a clear 503 when no key is configured
  const db = await getDb();

  let conversationId = input.conversationId ?? null;
  let created = false;
  if (conversationId) {
    const found = await db.query.aiConversations.findFirst({
      where: and(eq(schema.aiConversations.id, conversationId), eq(schema.aiConversations.userId, user.id)),
    });
    if (!found) throw new ApiError(404, "Conversation not found");
  } else {
    conversationId = newId();
    created = true;
    const title = input.message.length > 70 ? `${input.message.slice(0, 67).trimEnd()}…` : input.message;
    await db.insert(schema.aiConversations).values({ id: conversationId, userId: user.id, title, createdAt: nowIso(), updatedAt: nowIso() });
  }

  const history = await db
    .select()
    .from(schema.aiMessages)
    .where(and(eq(schema.aiMessages.userId, user.id), eq(schema.aiMessages.conversationId, conversationId)))
    .orderBy(asc(schema.aiMessages.createdAt));
  const userMessageId = newId();
  await db
    .insert(schema.aiMessages)
    .values({ id: userMessageId, userId: user.id, conversationId, role: "user", content: input.message, createdAt: nowIso(), updatedAt: nowIso() });

  const turns = normalise([
    ...history.slice(-40).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    { role: "user" as const, content: input.message },
  ]);
  const data = await loadDataset(user);
  const convId = conversationId;

  const rollback = async () => {
    await db.delete(schema.aiMessages).where(and(eq(schema.aiMessages.id, userMessageId), eq(schema.aiMessages.userId, user.id)));
    if (created) await db.delete(schema.aiConversations).where(and(eq(schema.aiConversations.id, convId), eq(schema.aiConversations.userId, user.id)));
  };

  return ndjsonStream(
    req,
    async (send, signal) => {
      send({ t: "start", conversationId: convId });
      const result = await streamAdvisor({ user, data, today: todayISO(), messages: turns, onText: (text) => send({ t: "delta", text }), signal });
      if (result.refused || !result.text.trim()) {
        throw new ApiError(422, "The AI service declined to answer that question. Try rephrasing it.");
      }
      const id = newId();
      const now = nowIso();
      await db.insert(schema.aiMessages).values({ id, userId: user.id, conversationId: convId, role: "assistant", content: result.text, createdAt: now, updatedAt: now });
      await db.update(schema.aiConversations).set({ updatedAt: now }).where(eq(schema.aiConversations.id, convId));
      send({ t: "done", conversationId: convId, messageId: id, model: result.model, truncated: result.truncated });
    },
    async (err) => {
      // Nothing was answered, so do not leave a dangling question in the saved conversation.
      await rollback().catch(() => undefined);
      return aiErrorMessage(err);
    },
  );
});
