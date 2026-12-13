import { z } from "zod";
import { ApiError, json, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { aiErrorMessage, suggestTaxReliefs } from "@/lib/server/ai";
import { loadDataset } from "@/lib/server/dataset";
import { yearOf } from "@/lib/finance/dates";

export const maxDuration = 300;

const body = z.object({ year: z.number().int().min(2000).max(2100) });

/** Asks the AI which untagged expenses of the year might qualify for a configured relief. Suggestions only. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const { year } = body.parse(await readJson(req));
  const data = await loadDataset(user);
  const categories = data.taxCategories
    .filter((c) => c.year === year && c.active && !c.automatic)
    .map((c) => ({ code: c.code, name: c.name, description: c.description, limitAmount: c.limitAmount }));
  if (!categories.length) throw new ApiError(400, `No relief categories are set up for assessment year ${year}.`);
  const expenses = data.expenses
    .filter((e) => yearOf(e.date) === year && !e.taxDeductible)
    .slice(0, 400)
    .map((e) => ({ id: e.id, name: e.name, merchant: e.merchant, category: e.category, amount: e.amount, date: e.date, notes: e.notes.slice(0, 200) }));
  if (!expenses.length) return json({ suggestions: [], examined: 0, model: null });
  try {
    const result = await suggestTaxReliefs({ userId: user.id, year, expenses, categories });
    return json({ suggestions: result.suggestions, examined: expenses.length, model: result.model });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    console.error("[tax-suggest]", err);
    throw new ApiError(502, aiErrorMessage(err));
  }
});
