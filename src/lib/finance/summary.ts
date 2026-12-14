import type {
  Budget,
  Commitment,
  Expense,
  Goal,
  GoalContribution,
  Income,
  Payment,
  Receipt,
  Subscription,
  TaxCategory,
  TaxRecord,
} from "@/db/schema";
import type { UserSettings } from "@/lib/settings";
import { DEBT_CATEGORIES, INSURANCE_CATEGORIES } from "@/lib/constants";
import { addDays, addMonthsYM, monthEnd, monthLabel, monthsBetween, ymOf, type DateRange } from "./dates";
import { pct, round2 } from "./format";
import {
  annualCost,
  commitmentDue,
  commitmentMonthCost,
  monthlyEquivalent,
  nextRenewal,
  subscriptionAnnual,
  subscriptionMonthCost,
  subscriptionMonthly,
  type DueStatus,
} from "./recurrence";

/** Everything the calculation engine needs. Loaded once per screen and passed to pure functions. */
export type Dataset = {
  incomes: Income[];
  expenses: Expense[];
  commitments: Commitment[];
  subscriptions: Subscription[];
  payments: Payment[];
  budgets: Budget[];
  goals: Goal[];
  goalContributions: GoalContribution[];
  taxCategories: TaxCategory[];
  taxRecords: TaxRecord[];
  receipts: Receipt[];
  settings: UserSettings;
};

export type MonthSummary = {
  ym: string;
  income: number;
  /** Recorded expense transactions */
  expenses: number;
  /** Commitments on a reserve basis (monthly equivalents; one-time payments in their due month) */
  commitments: number;
  /** Subscriptions on a monthly-equivalent basis */
  subscriptions: number;
  outflow: number;
  /** income − outflow */
  net: number;
  /** net ÷ income × 100; null when no income was recorded */
  savingsRate: number | null;
};

function sumBy<T>(rows: T[], pick: (r: T) => number): number {
  let t = 0;
  for (const r of rows) t += pick(r);
  return round2(t);
}

export function inRange(date: string, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

export function monthSummary(data: Dataset, ym: string): MonthSummary {
  const income = sumBy(
    data.incomes.filter((i) => ymOf(i.date) === ym),
    (i) => i.amount,
  );
  const expenses = sumBy(
    data.expenses.filter((e) => ymOf(e.date) === ym),
    (e) => e.amount,
  );
  const commitments = sumBy(data.commitments, (c) => commitmentMonthCost(c, ym));
  const subscriptions = sumBy(data.subscriptions, (s) => subscriptionMonthCost(s, ym));
  const outflow = round2(expenses + commitments + subscriptions);
  const net = round2(income - outflow);
  return { ym, income, expenses, commitments, subscriptions, outflow, net, savingsRate: income > 0 ? (net / income) * 100 : null };
}

export function monthSeries(data: Dataset, fromYM: string, toYM: string): MonthSummary[] {
  return monthsBetween(fromYM, toYM).map((ym) => monthSummary(data, ym));
}

export type RangeSummary = {
  range: DateRange;
  months: MonthSummary[];
  income: number;
  expenses: number;
  commitments: number;
  subscriptions: number;
  outflow: number;
  net: number;
  savingsRate: number | null;
};

/**
 * Totals for an arbitrary date range. Income and expenses are filtered by exact date;
 * commitments and subscriptions are counted for every calendar month the range touches.
 */
export function rangeSummary(data: Dataset, range: DateRange): RangeSummary {
  const months = monthsBetween(ymOf(range.from), ymOf(range.to)).map((ym) => {
    const base = monthSummary(data, ym);
    const income = sumBy(
      data.incomes.filter((i) => ymOf(i.date) === ym && inRange(i.date, range)),
      (i) => i.amount,
    );
    const expenses = sumBy(
      data.expenses.filter((e) => ymOf(e.date) === ym && inRange(e.date, range)),
      (e) => e.amount,
    );
    const outflow = round2(expenses + base.commitments + base.subscriptions);
    const net = round2(income - outflow);
    return { ...base, income, expenses, outflow, net, savingsRate: income > 0 ? (net / income) * 100 : null };
  });
  const income = sumBy(months, (m) => m.income);
  const expenses = sumBy(months, (m) => m.expenses);
  const commitments = sumBy(months, (m) => m.commitments);
  const subscriptions = sumBy(months, (m) => m.subscriptions);
  const outflow = round2(expenses + commitments + subscriptions);
  const net = round2(income - outflow);
  return { range, months, income, expenses, commitments, subscriptions, outflow, net, savingsRate: income > 0 ? (net / income) * 100 : null };
}

export type CategorySlice = { category: string; amount: number; count: number; share: number };

export function categoryBreakdown(expenses: Expense[], range: DateRange): CategorySlice[] {
  const map = new Map<string, { amount: number; count: number }>();
  let total = 0;
  for (const e of expenses) {
    if (!inRange(e.date, range)) continue;
    const cur = map.get(e.category) ?? { amount: 0, count: 0 };
    cur.amount += e.amount;
    cur.count += 1;
    map.set(e.category, cur);
    total += e.amount;
  }
  return [...map.entries()]
    .map(([category, v]) => ({ category, amount: round2(v.amount), count: v.count, share: pct(v.amount, total) }))
    .sort((a, b) => b.amount - a.amount);
}

export function incomeBreakdown(incomes: Income[], range: DateRange): CategorySlice[] {
  const map = new Map<string, { amount: number; count: number }>();
  let total = 0;
  for (const i of incomes) {
    if (!inRange(i.date, range)) continue;
    const cur = map.get(i.category) ?? { amount: 0, count: 0 };
    cur.amount += i.amount;
    cur.count += 1;
    map.set(i.category, cur);
    total += i.amount;
  }
  return [...map.entries()]
    .map(([category, v]) => ({ category, amount: round2(v.amount), count: v.count, share: pct(v.amount, total) }))
    .sort((a, b) => b.amount - a.amount);
}

/** Keeps the largest `max` slices and folds the rest into "Other". */
export function topSlices(slices: CategorySlice[], max = 6): CategorySlice[] {
  if (slices.length <= max) return slices;
  const head = slices.slice(0, max - 1);
  const tail = slices.slice(max - 1);
  const amount = round2(tail.reduce((t, s) => t + s.amount, 0));
  const total = slices.reduce((t, s) => t + s.amount, 0);
  return [...head, { category: "Other", amount, count: tail.reduce((t, s) => t + s.count, 0), share: pct(amount, total) }];
}

// ── Commitments & subscriptions ─────────────────────────────────────────────

export type CommitmentTotals = {
  /** Sum of commitments billed monthly */
  monthlyBilled: number;
  /** Sum of yearly cost of commitments billed less often than monthly */
  periodicAnnual: number;
  /** Monthly equivalent of every active recurring commitment */
  monthlyEquivalent: number;
  /** Yearly cost of every active recurring commitment */
  annualTotal: number;
  /** Monthly equivalent of debt repayments only */
  debtMonthly: number;
  count: number;
};

export function commitmentTotals(commitments: Commitment[]): CommitmentTotals {
  const active = commitments.filter((c) => c.active && c.frequency !== "once");
  return {
    monthlyBilled: sumBy(
      active.filter((c) => c.frequency === "monthly"),
      (c) => c.amount,
    ),
    periodicAnnual: sumBy(
      active.filter((c) => c.frequency !== "monthly"),
      (c) => annualCost(c.amount, c.frequency, c.customMonths),
    ),
    monthlyEquivalent: sumBy(active, (c) => monthlyEquivalent(c.amount, c.frequency, c.customMonths)),
    annualTotal: sumBy(active, (c) => annualCost(c.amount, c.frequency, c.customMonths)),
    debtMonthly: sumBy(
      active.filter((c) => DEBT_CATEGORIES.includes(c.category)),
      (c) => monthlyEquivalent(c.amount, c.frequency, c.customMonths),
    ),
    count: active.length,
  };
}

export type SubscriptionTotals = { monthly: number; annual: number; activeCount: number; annualBilledMonthlyEquivalent: number };

export function subscriptionTotals(subs: Subscription[]): SubscriptionTotals {
  const active = subs.filter((s) => s.status === "active");
  return {
    monthly: sumBy(active, subscriptionMonthly),
    annual: sumBy(active, subscriptionAnnual),
    activeCount: active.length,
    annualBilledMonthlyEquivalent: sumBy(
      active.filter((s) => s.billingCycle === "annual"),
      subscriptionMonthly,
    ),
  };
}

// ── Savings ─────────────────────────────────────────────────────────────────

export function totalSavings(data: Pick<Dataset, "goals" | "settings">): number {
  return round2(data.settings.otherSavings + data.goals.reduce((t, g) => t + g.currentAmount, 0));
}

/** Average of recorded monthly figures over the last `n` complete-or-current months that have any data. */
export function trailingAverages(data: Dataset, ym: string, n = 3): { income: number; expenses: number; months: number } {
  const months = monthSeries(data, addMonthsYM(ym, -(n - 1)), ym).filter((m) => m.income > 0 || m.expenses > 0);
  if (!months.length) return { income: 0, expenses: 0, months: 0 };
  return {
    income: round2(months.reduce((t, m) => t + m.income, 0) / months.length),
    expenses: round2(months.reduce((t, m) => t + m.expenses, 0) / months.length),
    months: months.length,
  };
}

/**
 * Estimated spend for a full year: average recorded monthly expenses × 12, plus the yearly cost
 * of current commitments and subscriptions. This is an estimate, not a recorded figure.
 */
export function estimatedYearlyExpenses(data: Dataset, ym: string): { total: number; basisMonths: number } {
  const avg = trailingAverages(data, ym, 6);
  const total = round2(avg.expenses * 12 + commitmentTotals(data.commitments).annualTotal + subscriptionTotals(data.subscriptions).annual);
  return { total, basisMonths: avg.months };
}

/**
 * The income that "share of income" figures should be measured against: this month's recorded income
 * once most of it has arrived, otherwise the average of the last complete months.
 */
export function incomeBasis(data: Dataset, ym: string, today?: string): { amount: number; basis: string } {
  const current = monthSummary(data, ym).income;
  const typical = typicalMonth(data, ym);
  if (current > 0 && !isIncomePending(data, ym, today)) return { amount: current, basis: `of ${monthLabel(ym, true)} income recorded so far` };
  if (typical.income > 0)
    return { amount: typical.income, basis: `of your typical monthly income (average of the last ${typical.months} complete month${typical.months === 1 ? "" : "s"})` };
  if (current > 0) return { amount: current, basis: `of ${monthLabel(ym, true)} income recorded so far` };
  return { amount: 0, basis: "" };
}

// ── Upcoming payments ───────────────────────────────────────────────────────

export type UpcomingKind = "loan" | "credit_card" | "insurance" | "annual" | "commitment" | "subscription";

export type UpcomingPayment = {
  id: string;
  source: "commitment" | "subscription";
  kind: UpcomingKind;
  name: string;
  category: string;
  amount: number;
  due: string;
  daysUntil: number;
  status: DueStatus;
  frequencyMonths: number;
  reminderDays: number;
};

function commitmentKind(c: Commitment): UpcomingKind {
  if (c.category === "Credit Card") return "credit_card";
  if (DEBT_CATEGORIES.includes(c.category)) return "loan";
  if (INSURANCE_CATEGORIES.includes(c.category)) return "insurance";
  if (c.frequency === "annual") return "annual";
  return "commitment";
}

/** Unpaid commitments and subscription renewals due within `horizonDays` (overdue items included). */
export function upcomingPayments(data: Dataset, today: string, horizonDays = 45): UpcomingPayment[] {
  const limit = addDays(today, horizonDays);
  const out: UpcomingPayment[] = [];
  for (const c of data.commitments) {
    const info = commitmentDue(c, data.payments, today);
    if (!info.due || info.daysUntil === null || info.due > limit) continue;
    out.push({
      id: c.id,
      source: "commitment",
      kind: commitmentKind(c),
      name: c.name,
      category: c.category,
      amount: c.amount,
      due: info.due,
      daysUntil: info.daysUntil,
      status: info.status,
      frequencyMonths: c.frequency === "once" ? 0 : (c.customMonths ?? 0) || { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 }[c.frequency] || 1,
      reminderDays: c.reminderEnabled ? c.reminderDays : -1,
    });
  }
  for (const s of data.subscriptions) {
    const due = nextRenewal(s, today);
    if (!due || due > limit) continue;
    const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
    out.push({
      id: s.id,
      source: "subscription",
      kind: "subscription",
      name: s.name,
      category: s.category,
      amount: s.price,
      due,
      daysUntil: days,
      status: days === 0 ? "due_today" : "upcoming",
      frequencyMonths: s.billingCycle === "annual" ? 12 : s.billingCycle === "quarterly" ? 3 : 1,
      reminderDays: -1,
    });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || b.amount - a.amount);
}

// ── Budgets ─────────────────────────────────────────────────────────────────

export type BudgetLevel = "ok" | "warn75" | "warn90" | "over";

export type BudgetStatus = {
  budget: Budget;
  spent: number;
  remaining: number;
  /** Percentage of the budget used (can exceed 100) */
  used: number;
  level: BudgetLevel;
};

export function budgetLevel(used: number): BudgetLevel {
  if (used > 100) return "over";
  if (used >= 90) return "warn90";
  if (used >= 75) return "warn75";
  return "ok";
}

export function budgetStatuses(data: Pick<Dataset, "budgets" | "expenses">, ym: string): BudgetStatus[] {
  const spentBy = new Map<string, number>();
  for (const e of data.expenses) {
    if (ymOf(e.date) !== ym) continue;
    spentBy.set(e.category, (spentBy.get(e.category) ?? 0) + e.amount);
  }
  return data.budgets
    .map((budget) => {
      const spent = round2(spentBy.get(budget.category) ?? 0);
      const used = budget.amount > 0 ? (spent / budget.amount) * 100 : spent > 0 ? 999 : 0;
      return { budget, spent, remaining: round2(budget.amount - spent), used, level: budgetLevel(used) };
    })
    .sort((a, b) => b.used - a.used);
}

// ── Dashboard headline figures ──────────────────────────────────────────────

export type Overview = {
  ym: string;
  month: MonthSummary;
  previous: MonthSummary;
  commitments: CommitmentTotals;
  subscriptions: SubscriptionTotals;
  /** Income minus expenses, commitments and subscriptions for the month */
  availableBalance: number;
  totalSavings: number;
  estimatedYearlyExpenses: number;
  estimateBasisMonths: number;
  /** Commitments + subscriptions as a share of income (see `incomePending`); null without income */
  committedShare: number | null;
  /** Average recorded income of the last complete months (up to 3) — a calculated figure */
  typicalIncome: number;
  typicalIncomeMonths: number;
  /** Average savings rate over those same complete months; null without income */
  typicalSavingsRate: number | null;
  /**
   * True while the month is still running and most of the usual income has not been recorded yet.
   * Ratios then use the typical income instead, because a full month of commitments set against
   * a few days of income says nothing useful.
   */
  incomePending: boolean;
};

/** Average income and savings rate of the last `n` complete months before `ym` that recorded income. */
export function typicalMonth(data: Dataset, ym: string, n = 3): { income: number; savingsRate: number | null; months: number } {
  const months = monthSeries(data, addMonthsYM(ym, -6), addMonthsYM(ym, -1))
    .filter((m) => m.income > 0)
    .slice(-n);
  if (!months.length) return { income: 0, savingsRate: null, months: 0 };
  const income = months.reduce((t, m) => t + m.income, 0) / months.length;
  const net = months.reduce((t, m) => t + m.net, 0) / months.length;
  return { income: round2(income), savingsRate: (net / income) * 100, months: months.length };
}

/** Is `ym` the running month, with clearly less income recorded so far than a typical month brings in? */
export function isIncomePending(data: Dataset, ym: string, today?: string): boolean {
  if (!today || ymOf(today) !== ym || today >= monthEnd(ym)) return false;
  const typical = typicalMonth(data, ym);
  if (typical.income <= 0) return false;
  return monthSummary(data, ym).income < typical.income * 0.6;
}

export function overview(data: Dataset, ym: string, today?: string): Overview {
  const month = monthSummary(data, ym);
  const typical = typicalMonth(data, ym);
  const incomePending = isIncomePending(data, ym, today);
  const incomeBasis = incomePending ? typical.income : month.income;
  const previous = monthSummary(data, addMonthsYM(ym, -1));
  const est = estimatedYearlyExpenses(data, ym);
  return {
    ym,
    month,
    previous,
    commitments: commitmentTotals(data.commitments),
    subscriptions: subscriptionTotals(data.subscriptions),
    availableBalance: month.net,
    totalSavings: totalSavings(data),
    estimatedYearlyExpenses: est.total,
    estimateBasisMonths: est.basisMonths,
    committedShare: incomeBasis > 0 ? pct(month.commitments + month.subscriptions, incomeBasis) : null,
    typicalIncome: typical.income,
    typicalIncomeMonths: typical.months,
    typicalSavingsRate: typical.savingsRate,
    incomePending,
  };
}
