import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, nowIso, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { aiErrorMessage, getAi, streamAdvisor } from "@/lib/server/ai";
import { newId } from "@/lib/server/crypto";
import { loadDataset } from "@/lib/server/dataset";
import { ndjsonStream } from "@/lib/server/ndjson";
import { INSIGHT_TYPES, insightPrompt, type InsightType } from "@/lib/finance/ai-context";
import { addMonthsYM, monthLabel, todayISO, ymOf } from "@/lib/finance/dates";
import { budgetRecommendations, monthReviewFacts } from "@/lib/finance/insights";

export const maxDuration = 300;

export const GET = route(async () => {
  const user = await requireUser();
  const db = await getDb();
  const rows = await db.select().from(schema.aiInsights).where(eq(schema.aiInsights.userId, user.id)).orderBy(desc(schema.aiInsights.createdAt)).limit(80);
  return json(rows);
});

const body = z.object({
  type: z.enum(INSIGHT_TYPES.map((t) => t.type) as [InsightType, ...InsightType[]]),
  /** YYYY-MM for a monthly review */
  period: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  item: z.string().trim().max(120).optional(),
  price: z.number().positive().max(100_000_000).optional(),
  target: z.number().positive().max(100_000_000).optional(),
});

/** Generates a report or plan with the AI advisor, streams it, and stores it as an AI insight. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const input = body.parse(await readJson(req));
  await getAi(user.id);
  const data = await loadDataset(user);
  const today = todayISO();
  const ym = ymOf(today);
  const meta = INSIGHT_TYPES.find((t) => t.type === input.type)!;

  let period = "";
  let title = meta.title;
  let facts: string | undefined;
  if (input.type === "monthly_review") {
    period = input.period ?? addMonthsYM(ym, -1);
    if (period > ym) throw new ApiError(400, "That month has not happened yet.");
    title = `Financial review — ${monthLabel(period, true)}`;
    facts = JSON.stringify(monthReviewFacts(data, period));
  } else if (input.type === "affordability") {
    if (!input.item || !input.price) throw new ApiError(400, "Enter what you want to buy and its price.");
    title = `Can I afford: ${input.item}`;
    period = today;
  } else if (input.type === "budget_recommendations") {
    facts = JSON.stringify(budgetRecommendations(data, ym));
    period = ym;
  } else {
    period = ym;
    if (input.type === "savings_plan" && input.target) title = `Savings plan — RM ${input.target.toLocaleString("en-MY")} a month`;
  }
  const prompt = insightPrompt(input.type, { period, item: input.item, price: input.price, target: input.target, facts });

  return ndjsonStream(
    req,
    async (send, signal) => {
      send({ t: "start" });
      const result = await streamAdvisor({
        user,
        data,
        today,
        messages: [{ role: "user", content: prompt }],
        effort: "high",
        onText: (text) => send({ t: "delta", text }),
        signal,
      });
      if (result.refused || !result.text.trim()) throw new ApiError(422, "The AI service declined to produce this report.");
      const db = await getDb();
      const now = nowIso();
      const row = { id: newId(), userId: user.id, type: input.type, title, period, content: result.text, model: result.model, createdAt: now, updatedAt: now, isDemo: false };
      await db.insert(schema.aiInsights).values(row);
      send({ t: "done", insight: row, truncated: result.truncated });
    },
    aiErrorMessage,
  );
});
