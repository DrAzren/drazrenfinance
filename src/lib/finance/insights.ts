import type { Expense, Goal, Subscription } from "@/db/schema";
import { addMonthsYM, diffMonthsYM, monthStart, monthEnd, ymOf } from "./dates";
import { round2 } from "./format";
import { subscriptionAnnual, subscriptionMonthly } from "./recurrence";
import { monthSummary, type Dataset } from "./summary";

// ── Subscriptions ───────────────────────────────────────────────────────────

export type SubscriptionFinding = {
  kind: "unused" | "duplicate" | "expensive" | "downgrade" | "annual_saving";
  title: string;
  detail: string;
  subscriptionIds: string[];
  /** Estimated yearly saving if acted on (RM) — an estimate, not a recorded figure */
  potentialAnnualSaving: number;
};

/** Services that do broadly the same job; holding two from one group is flagged as a possible duplicate. */
const OVERLAP_GROUPS: { label: string; match: RegExp }[] = [
  { label: "AI assistants", match: /chatgpt|openai|claude|anthropic|gemini|copilot|perplexity|grok|mistral|poe\b/i },
  { label: "cloud storage", match: /google one|icloud|dropbox|onedrive|box\b|pcloud|mega\b/i },
  { label: "video streaming", match: /netflix|disney|hbo|max\b|prime video|viu|astro|apple tv|youtube premium|iqiyi|hulu/i },
  { label: "music streaming", match: /spotify|apple music|youtube music|tidal|deezer|joox/i },
  { label: "design tools", match: /adobe|canva|figma|affinity|sketch\b/i },
  { label: "note-taking & productivity", match: /notion|evernote|obsidian|todoist|craft\b/i },
  { label: "video meetings", match: /zoom|teams|webex|google meet/i },
];

export function analyseSubscriptions(subs: Subscription[], monthlyIncome: number): SubscriptionFinding[] {
  const active = subs.filter((s) => s.status === "active");
  const findings: SubscriptionFinding[] = [];

  for (const s of active) {
    if (s.usage === "rarely") {
      findings.push({
        kind: "unused",
        title: `${s.name} is rarely used`,
        detail: `You marked ${s.name} as rarely used. Cancelling it would free about RM ${subscriptionMonthly(s).toFixed(2)} a month.`,
        subscriptionIds: [s.id],
        potentialAnnualSaving: subscriptionAnnual(s),
      });
    }
  }

  for (const group of OVERLAP_GROUPS) {
    const members = active.filter((s) => group.match.test(`${s.name} ${s.provider}`));
    if (members.length >= 2) {
      const sorted = [...members].sort((a, b) => subscriptionMonthly(b) - subscriptionMonthly(a));
      const cheapestDropped = sorted[sorted.length - 1];
      findings.push({
        kind: "duplicate",
        title: `${members.length} overlapping ${group.label}`,
        detail: `${members.map((m) => m.name).join(", ")} cover similar ground. Check whether you need all of them.`,
        subscriptionIds: members.map((m) => m.id),
        potentialAnnualSaving: subscriptionAnnual(cheapestDropped),
      });
    }
  }

  // Same category with 3+ services that the name matcher did not already catch.
  const byCategory = new Map<string, Subscription[]>();
  for (const s of active) byCategory.set(s.category, [...(byCategory.get(s.category) ?? []), s]);
  for (const [category, members] of byCategory) {
    if (members.length < 3 || category === "Other") continue;
    const already = findings.some((f) => f.kind === "duplicate" && members.every((m) => f.subscriptionIds.includes(m.id)));
    if (already) continue;
    findings.push({
      kind: "duplicate",
      title: `${members.length} subscriptions in ${category}`,
      detail: `${members.map((m) => m.name).join(", ")} are all filed under ${category}. Review for overlap.`,
      subscriptionIds: members.map((m) => m.id),
      potentialAnnualSaving: 0,
    });
  }

  const monthlyTotal = active.reduce((t, s) => t + subscriptionMonthly(s), 0);
  for (const s of active) {
    const m = subscriptionMonthly(s);
    const share = monthlyTotal > 0 ? m / monthlyTotal : 0;
    if (active.length >= 3 && share >= 0.3 && m >= 50) {
      findings.push({
        kind: "expensive",
        title: `${s.name} is your most expensive subscription`,
        detail: `At RM ${m.toFixed(2)} a month it makes up ${(share * 100).toFixed(0)}% of your subscription spend. Check whether a lower tier would do.`,
        subscriptionIds: [s.id],
        potentialAnnualSaving: 0,
      });
    } else if (s.usage === "monthly" && m >= 40) {
      findings.push({
        kind: "downgrade",
        title: `Consider a lower ${s.name} plan`,
        detail: `You use ${s.name} only a few times a month but pay RM ${m.toFixed(2)} monthly. A cheaper tier or pay-as-you-go option may fit better.`,
        subscriptionIds: [s.id],
        potentialAnnualSaving: 0,
      });
    }
  }

  if (monthlyIncome > 0 && monthlyTotal / monthlyIncome > 0.05) {
    findings.push({
      kind: "expensive",
      title: "Subscriptions exceed 5% of income",
      detail: `Subscriptions cost RM ${monthlyTotal.toFixed(2)} a month, ${((monthlyTotal / monthlyIncome) * 100).toFixed(1)}% of the monthly income they are measured against.`,
      subscriptionIds: active.map((s) => s.id),
      potentialAnnualSaving: 0,
    });
  }

  return findings.sort((a, b) => b.potentialAnnualSaving - a.potentialAnnualSaving);
}

// ── Unusual spending ────────────────────────────────────────────────────────

export type UnusualSpend = {
  kind: "large_transaction" | "category_spike";
  category: string;
  title: string;
  detail: string;
  amount: number;
  baseline: number;
  expenseId?: string;
};

/**
 * Flags spending in `ym` that is out of line with the previous months:
 *  - a single transaction far above the usual size for its category (needs 5+ past transactions), or
 *  - a category total at least 50% and RM 100 above its average over the prior 3 months.
 */
export function unusualSpending(expenses: Expense[], ym: string): UnusualSpend[] {
  const from = monthStart(addMonthsYM(ym, -6));
  const history = expenses.filter((e) => e.date >= from && e.date < monthStart(ym));
  const current = expenses.filter((e) => ymOf(e.date) === ym);
  const out: UnusualSpend[] = [];

  const histByCat = new Map<string, Expense[]>();
  for (const e of history) histByCat.set(e.category, [...(histByCat.get(e.category) ?? []), e]);

  for (const e of current) {
    const past = histByCat.get(e.category) ?? [];
    if (past.length < 5) continue;
    const mean = past.reduce((t, p) => t + p.amount, 0) / past.length;
    const sd = Math.sqrt(past.reduce((t, p) => t + (p.amount - mean) ** 2, 0) / past.length);
    const threshold = Math.max(mean + 2.5 * sd, mean * 2);
    if (e.amount > threshold && e.amount - mean >= 100) {
      out.push({
        kind: "large_transaction",
        category: e.category,
        title: `Unusually large ${e.category} expense`,
        detail: `${e.name} at RM ${e.amount.toFixed(2)} is well above your typical ${e.category} transaction of about RM ${mean.toFixed(2)}.`,
        amount: e.amount,
        baseline: round2(mean),
        expenseId: e.id,
      });
    }
  }

  const priorMonths = [1, 2, 3].map((i) => addMonthsYM(ym, -i));
  const totalsFor = (month: string) => {
    const m = new Map<string, number>();
    for (const e of expenses) if (ymOf(e.date) === month) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    return m;
  };
  const currentTotals = totalsFor(ym);
  const priorTotals = priorMonths.map(totalsFor);
  const monthsWithData = priorTotals.filter((m) => m.size > 0).length;
  if (monthsWithData >= 2) {
    for (const [category, amount] of currentTotals) {
      const baseline = priorTotals.reduce((t, m) => t + (m.get(category) ?? 0), 0) / monthsWithData;
      if (baseline > 0 && amount >= baseline * 1.5 && amount - baseline >= 100) {
        out.push({
          kind: "category_spike",
          category,
          title: `${category} spending is up sharply`,
          detail: `RM ${amount.toFixed(2)} so far this month against a recent monthly average of RM ${baseline.toFixed(2)} (+${(((amount - baseline) / baseline) * 100).toFixed(0)}%).`,
          amount: round2(amount),
          baseline: round2(baseline),
        });
      }
    }
  }
  return out.sort((a, b) => b.amount - b.baseline - (a.amount - a.baseline));
}

// ── Budget recommendations ──────────────────────────────────────────────────

export type BudgetRecommendation = {
  category: string;
  currentBudget: number | null;
  /** Average monthly spend over the months examined */
  average: number;
  /** Highest monthly spend over the months examined */
  peak: number;
  monthsExamined: number;
  suggested: number;
  reason: string;
};

const roundTo = (n: number, step: number) => Math.ceil(n / step) * step;

/**
 * Suggests a monthly budget per category from up to 6 months of history:
 * the average plus a 10% buffer, rounded up to a tidy figure. Categories with a budget
 * that is within 15% of the suggestion are left alone.
 */
export function budgetRecommendations(data: Pick<Dataset, "expenses" | "budgets">, ym: string): BudgetRecommendation[] {
  const months = [1, 2, 3, 4, 5, 6].map((i) => addMonthsYM(ym, -i));
  const perMonth = months.map((m) => {
    const totals = new Map<string, number>();
    for (const e of data.expenses) if (ymOf(e.date) === m) totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
    return totals;
  });
  const examined = perMonth.filter((m) => m.size > 0);
  if (examined.length < 2) return [];
  const categories = new Set<string>();
  for (const m of examined) for (const c of m.keys()) categories.add(c);

  const out: BudgetRecommendation[] = [];
  for (const category of categories) {
    const values = examined.map((m) => m.get(category) ?? 0);
    const average = values.reduce((a, b) => a + b, 0) / values.length;
    if (average < 30) continue;
    const peak = Math.max(...values);
    const suggested = roundTo(average * 1.1, average >= 500 ? 50 : 10);
    const existing = data.budgets.find((b) => b.category === category);
    const currentBudget = existing?.amount ?? null;
    let reason: string;
    if (currentBudget === null) {
      reason = `No budget set. You average RM ${average.toFixed(0)} a month here.`;
    } else if (currentBudget < average * 0.85) {
      reason = `Your budget is below what you actually spend (average RM ${average.toFixed(0)}), so it is exceeded most months. A realistic limit is easier to keep.`;
    } else if (currentBudget > suggested * 1.15) {
      reason = `You consistently spend less than this budget (average RM ${average.toFixed(0)}). Tightening it frees money for savings.`;
    } else {
      continue;
    }
    out.push({ category, currentBudget, average: round2(average), peak: round2(peak), monthsExamined: examined.length, suggested, reason });
  }
  return out.sort((a, b) => b.average - a.average);
}

// ── Goals ───────────────────────────────────────────────────────────────────

export type GoalPlan = {
  goal: Goal;
  progress: number;
  remaining: number;
  /** Whole months until the target date (0 when due this month or passed); null without a date */
  monthsLeft: number | null;
  /** Monthly saving needed to reach the target on time; null without a date */
  requiredMonthly: number | null;
  /** At the planned monthly contribution, the month the goal would be reached; null if no contribution */
  projectedYM: string | null;
  status: "achieved" | "on_track" | "behind" | "overdue" | "no_date" | "no_plan";
};

export function goalPlan(goal: Goal, today: string): GoalPlan {
  const remaining = round2(Math.max(0, goal.targetAmount - goal.currentAmount));
  const progress = goal.targetAmount > 0 ? Math.min(100, (goal.currentAmount / goal.targetAmount) * 100) : 0;
  const ym = ymOf(today);
  const monthsLeft = goal.targetDate ? Math.max(0, diffMonthsYM(ym, ymOf(goal.targetDate))) : null;
  const requiredMonthly = monthsLeft === null ? null : round2(remaining / Math.max(1, monthsLeft));
  const projectedYM =
    goal.monthlyContribution > 0 && remaining > 0 ? addMonthsYM(ym, Math.ceil(remaining / goal.monthlyContribution)) : null;

  let status: GoalPlan["status"];
  if (remaining <= 0) status = "achieved";
  else if (!goal.targetDate) status = goal.monthlyContribution > 0 ? "no_date" : "no_plan";
  else if (goal.targetDate < today) status = "overdue";
  else if (goal.monthlyContribution <= 0) status = "no_plan";
  else status = goal.monthlyContribution + 0.005 >= (requiredMonthly ?? 0) ? "on_track" : "behind";

  return { goal, progress, remaining, monthsLeft, requiredMonthly, projectedYM, status };
}

// ── Month review (deterministic facts handed to the AI, and shown when AI is not connected) ──

export type MonthReviewFacts = {
  ym: string;
  income: number;
  expenses: number;
  commitments: number;
  subscriptions: number;
  net: number;
  savingsRate: number | null;
  previous: { ym: string; income: number; expenses: number; net: number };
  topCategories: { category: string; amount: number; previous: number; change: number | null }[];
  unusual: UnusualSpend[];
  overBudget: { category: string; budget: number; spent: number }[];
  concerns: string[];
};

export function monthReviewFacts(data: Dataset, ym: string): MonthReviewFacts {
  const cur = monthSummary(data, ym);
  const prevYM = addMonthsYM(ym, -1);
  const prev = monthSummary(data, prevYM);
  const totals = (month: string) => {
    const m = new Map<string, number>();
    for (const e of data.expenses) if (e.date >= monthStart(month) && e.date <= monthEnd(month)) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    return m;
  };
  const curCats = totals(ym);
  const prevCats = totals(prevYM);
  const topCategories = [...curCats.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([category, amount]) => {
      const previous = prevCats.get(category) ?? 0;
      return { category, amount: round2(amount), previous: round2(previous), change: previous > 0 ? ((amount - previous) / previous) * 100 : null };
    });
  const overBudget = data.budgets
    .map((b) => ({ category: b.category, budget: b.amount, spent: round2(curCats.get(b.category) ?? 0) }))
    .filter((b) => b.spent > b.budget);
  const concerns: string[] = [];
  if (cur.income > 0 && cur.net < 0) concerns.push(`Outflows exceeded income by RM ${Math.abs(cur.net).toFixed(2)}.`);
  if (cur.savingsRate !== null && cur.savingsRate >= 0 && cur.savingsRate < 10)
    concerns.push(`Only ${cur.savingsRate.toFixed(0)}% of income was left after all outflows.`);
  if (cur.income > 0 && (cur.commitments + cur.subscriptions) / cur.income > 0.5)
    concerns.push(`Commitments and subscriptions took ${(((cur.commitments + cur.subscriptions) / cur.income) * 100).toFixed(0)}% of income.`);
  if (overBudget.length) concerns.push(`${overBudget.length} budget${overBudget.length === 1 ? " was" : "s were"} exceeded.`);
  if (prev.expenses > 0 && cur.expenses > prev.expenses * 1.2)
    concerns.push(`Spending rose ${(((cur.expenses - prev.expenses) / prev.expenses) * 100).toFixed(0)}% on the previous month.`);

  return {
    ym,
    income: cur.income,
    expenses: cur.expenses,
    commitments: cur.commitments,
    subscriptions: cur.subscriptions,
    net: cur.net,
    savingsRate: cur.savingsRate,
    previous: { ym: prevYM, income: prev.income, expenses: prev.expenses, net: prev.net },
    topCategories,
    unusual: unusualSpending(data.expenses, ym),
    overBudget,
    concerns,
  };
}
