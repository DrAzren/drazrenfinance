import { addMonthsYM, monthLabel } from "./dates";
import { clamp, round2 } from "./format";
import { budgetStatuses, commitmentTotals, isIncomePending, monthSeries, subscriptionTotals, type Dataset, type MonthSummary } from "./summary";
import { commitmentMonthCost, subscriptionMonthCost } from "./recurrence";
import { DEBT_CATEGORIES } from "@/lib/constants";

export type HealthFactorKey =
  | "savings"
  | "debt"
  | "commitments"
  | "spending"
  | "emergency"
  | "subscriptions"
  | "stability";

export type HealthFactor = {
  key: HealthFactorKey;
  label: string;
  weight: number;
  /** 0–100, or null when there is not enough data to judge */
  score: number | null;
  /** The measured value in plain words, e.g. "18% of income saved" */
  value: string;
  /** What "good" looks like */
  benchmark: string;
};

export type HealthScore = {
  ym: string;
  /** 0–100, or null when there is not enough recorded data */
  score: number | null;
  band: "excellent" | "good" | "fair" | "needs_attention" | "insufficient";
  bandLabel: string;
  factors: HealthFactor[];
  /** How many months of data the score is based on */
  basisMonths: number;
};

/** Linear score: `good` or better → 100, `bad` or worse → 0. Works in either direction. */
function scale(value: number, bad: number, good: number): number {
  if (good === bad) return 100;
  return clamp(((value - bad) / (good - bad)) * 100, 0, 100);
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Financial health score for the month `ym`, built only from recorded data.
 * Each factor is scored 0–100 against a widely used rule of thumb and combined by weight;
 * factors without enough data are left out and the remaining weights are rescaled.
 */
/**
 * `today` lets the score recognise a month that is still running: until most of the usual income has
 * been recorded, ratios are based on the preceding complete months rather than a few days of income.
 */
export function healthScore(data: Dataset, ym: string, today?: string): HealthScore {
  const pending = isIncomePending(data, ym, today);
  const window = monthSeries(data, addMonthsYM(ym, -5), ym);
  const usable = pending ? window.slice(0, -1) : window;
  const withIncome = usable.filter((m) => m.income > 0);
  const recent = usable.slice(-3).filter((m) => m.income > 0);
  const basis = recent.length ? recent : withIncome.slice(-3);
  const income = avg(basis.map((m) => m.income));
  const hasIncome = income > 0;

  const debtMonthly = round2(
    data.commitments
      .filter((c) => DEBT_CATEGORIES.includes(c.category))
      .reduce((t, c) => t + commitmentMonthCost(c, ym), 0),
  );
  const commitMonthly = round2(data.commitments.reduce((t, c) => t + commitmentMonthCost(c, ym), 0));
  const subsMonthly = round2(data.subscriptions.reduce((t, s) => t + subscriptionMonthCost(s, ym), 0));
  const avgExpenses = avg(basis.map((m) => m.expenses));

  const factors: HealthFactor[] = [];

  // 1. Savings ratio
  const savingsRate = hasIncome ? (avg(basis.map((m) => m.net)) / income) * 100 : null;
  factors.push({
    key: "savings",
    label: "Savings ratio",
    weight: 20,
    score: savingsRate === null ? null : scale(savingsRate, 0, 20),
    value: savingsRate === null ? "No income recorded" : `${savingsRate.toFixed(0)}% of income left after all outflows`,
    benchmark: "20% or more",
  });

  // 2. Debt-to-income
  const dti = hasIncome ? (debtMonthly / income) * 100 : null;
  factors.push({
    key: "debt",
    label: "Debt-to-income",
    weight: 15,
    score: dti === null ? null : scale(dti, 50, 15),
    value: dti === null ? "No income recorded" : `${dti.toFixed(0)}% of income goes to loan and card repayments`,
    benchmark: "Below 35%",
  });

  // 3. Commitment burden
  const burden = hasIncome ? ((commitMonthly + subsMonthly) / income) * 100 : null;
  factors.push({
    key: "commitments",
    label: "Commitment burden",
    weight: 15,
    score: burden === null ? null : scale(burden, 70, 30),
    value: burden === null ? "No income recorded" : `${burden.toFixed(0)}% of income is committed before any spending`,
    benchmark: "Below 50%",
  });

  // 4. Spending patterns: budget discipline + month-on-month drift
  const current = window[window.length - 1];
  const prior = window.slice(-4, -1).filter((m) => m.expenses > 0);
  const budgets = budgetStatuses(data, ym);
  const parts: number[] = [];
  let spendingValue = "Not enough spending history";
  if (budgets.length) {
    const within = budgets.filter((b) => b.level !== "over").length;
    parts.push((within / budgets.length) * 100);
    spendingValue = `${within} of ${budgets.length} budgets within limit`;
  }
  if (prior.length && current.expenses > 0) {
    const baseline = avg(prior.map((m) => m.expenses));
    const drift = ((current.expenses - baseline) / baseline) * 100;
    parts.push(scale(drift, 50, 0));
    const driftText = `spending ${drift >= 0 ? "+" : "−"}${Math.abs(drift).toFixed(0)}% vs recent average`;
    spendingValue = budgets.length ? `${spendingValue}; ${driftText}` : driftText.charAt(0).toUpperCase() + driftText.slice(1);
  }
  factors.push({
    key: "spending",
    label: "Spending patterns",
    weight: 15,
    score: parts.length ? avg(parts) : null,
    value: spendingValue,
    benchmark: "Within budgets, no sudden jumps",
  });

  // 5. Emergency fund adequacy
  const emergencyGoals = data.goals.filter((g) => g.type === "emergency");
  const emergencyFund = emergencyGoals.length
    ? emergencyGoals.reduce((t, g) => t + g.currentAmount, 0)
    : data.settings.otherSavings;
  const essential = commitMonthly + subsMonthly + avgExpenses;
  const targetMonths = data.settings.emergencyFundMonths || 6;
  const monthsCovered = essential > 0 ? emergencyFund / essential : null;
  factors.push({
    key: "emergency",
    label: "Emergency fund",
    weight: 15,
    score: monthsCovered === null ? null : scale(monthsCovered, 0, targetMonths),
    value:
      monthsCovered === null
        ? "No outflows recorded yet"
        : `${monthsCovered.toFixed(1)} months of outflows covered${emergencyGoals.length ? "" : " (from other savings)"}`,
    benchmark: `${targetMonths} months`,
  });

  // 6. Subscription burden
  const subShare = hasIncome ? (subsMonthly / income) * 100 : null;
  factors.push({
    key: "subscriptions",
    label: "Subscription burden",
    weight: 10,
    score: subShare === null ? null : scale(subShare, 10, 2),
    value: subShare === null ? "No income recorded" : `${subShare.toFixed(1)}% of income on subscriptions`,
    benchmark: "Below 5%",
  });

  // 7. Cash-flow stability
  let stability: number | null = null;
  let stabilityValue = "Needs at least 2 months of income data";
  if (withIncome.length >= 2) {
    const positive = withIncome.filter((m) => m.net >= 0).length;
    const positiveShare = (positive / withIncome.length) * 100;
    const incomes = withIncome.map((m) => m.income);
    const mean = avg(incomes);
    const sd = Math.sqrt(avg(incomes.map((x) => (x - mean) ** 2)));
    const variability = mean > 0 ? (sd / mean) * 100 : 0;
    stability = positiveShare * 0.7 + scale(variability, 50, 10) * 0.3;
    stabilityValue = `${positive} of ${withIncome.length} months cash-flow positive`;
  }
  factors.push({
    key: "stability",
    label: "Cash-flow stability",
    weight: 10,
    score: stability,
    value: stabilityValue,
    benchmark: "Positive every month",
  });

  const scored = factors.filter((f) => f.score !== null);
  const weight = scored.reduce((t, f) => t + f.weight, 0);
  // Require the income-based core before showing a number at all.
  const enough = hasIncome && weight >= 60;
  const score = enough ? Math.round(scored.reduce((t, f) => t + (f.score as number) * f.weight, 0) / weight) : null;
  const band =
    score === null ? "insufficient" : score >= 80 ? "excellent" : score >= 65 ? "good" : score >= 45 ? "fair" : "needs_attention";
  const bandLabel = {
    excellent: "Excellent",
    good: "Good",
    fair: "Fair",
    needs_attention: "Needs attention",
    insufficient: "Not enough data",
  }[band];

  for (const f of factors) if (f.score !== null) f.score = Math.round(f.score);
  return { ym, score, band, bandLabel, factors, basisMonths: basis.length };
}

export type HealthExplanation = {
  /** Change vs the previous month; null when either month lacks a score */
  delta: number | null;
  headline: string;
  /** Factor-level reasons, most influential first */
  reasons: { key: HealthFactorKey; label: string; change: number; text: string }[];
  strengths: HealthFactor[];
  weaknesses: HealthFactor[];
};

/** Explains why the score moved since last month, using the factor-level differences. */
export function explainHealth(current: HealthScore, previous: HealthScore): HealthExplanation {
  const strengths = current.factors.filter((f) => f.score !== null && f.score >= 75).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const weaknesses = current.factors.filter((f) => f.score !== null && f.score < 50).sort((a, b) => (a.score ?? 0) - (b.score ?? 0));

  if (current.score === null) {
    return {
      delta: null,
      headline: "Record at least one month of income and expenses to unlock your financial health score.",
      reasons: [],
      strengths,
      weaknesses,
    };
  }
  const reasons = current.factors
    .map((f) => {
      const prev = previous.factors.find((p) => p.key === f.key);
      if (f.score === null || !prev || prev.score === null) return null;
      const change = f.score - prev.score;
      return { key: f.key, label: f.label, change, impact: (change * f.weight) / 100, text: f.value };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null && Math.abs(r.change) >= 3)
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
    .slice(0, 3)
    .map(({ key, label, change, text }) => ({ key, label, change, text }));

  const delta = previous.score === null ? null : current.score - previous.score;
  let headline: string;
  if (delta === null) {
    headline = `Your first score for ${monthLabel(current.ym, true)}. It will be compared month to month from here.`;
  } else if (Math.abs(delta) < 2) {
    headline = `Steady — essentially unchanged from ${monthLabel(previous.ym, true)}.`;
  } else {
    const dir = delta > 0 ? "Up" : "Down";
    const drivers = reasons.filter((r) => Math.sign(r.change) === Math.sign(delta)).map((r) => r.label.toLowerCase());
    headline = `${dir} ${Math.abs(delta)} point${Math.abs(delta) === 1 ? "" : "s"} from ${monthLabel(previous.ym, true)}${
      drivers.length ? `, mainly due to ${drivers.slice(0, 2).join(" and ")}` : ""
    }.`;
  }
  return { delta, headline, reasons, strengths, weaknesses };
}

/** Score for each of the last `n` months (uses today's goal balances — historical balances are not stored). */
export function healthTrend(data: Dataset, ym: string, n = 12, today?: string): { ym: string; score: number | null }[] {
  const out: { ym: string; score: number | null }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = addMonthsYM(ym, -i);
    out.push({ ym: m, score: healthScore(data, m, today).score });
  }
  return out;
}

export type { MonthSummary };
export { commitmentTotals, subscriptionTotals };
