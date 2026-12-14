import type { Dataset } from "./summary";
import {
  budgetStatuses,
  categoryBreakdown,
  commitmentTotals,
  incomeBreakdown,
  monthSeries,
  overview,
  subscriptionTotals,
  trailingAverages,
  upcomingPayments,
} from "./summary";
import { addMonthsYM, monthEnd, monthLabel, monthStart, ymOf } from "./dates";
import { round2 } from "./format";
import { healthScore } from "./health";
import { analyseSubscriptions, goalPlan, unusualSpending } from "./insights";
import { annualCost, commitmentDue, frequencyLabel, monthlyEquivalent, nextRenewal, subscriptionAnnual, subscriptionMonthly } from "./recurrence";
import { taxYearSummary } from "./tax";

const rm = (n: number) => round2(n);

/**
 * Builds the factual briefing the AI advisor works from. Every number here is either read
 * straight from the user's records or calculated by the app's finance engine, and estimates
 * are labelled as such — the model is told to use nothing else.
 */
export function buildAiContext(data: Dataset, today: string, profile: { name: string; currency: string }): string {
  const ym = ymOf(today);
  const o = overview(data, ym, today);
  const series = monthSeries(data, addMonthsYM(ym, -11), ym).filter((m) => m.income > 0 || m.expenses > 0);
  const avg3 = trailingAverages(data, addMonthsYM(ym, -1), 3);
  const health = healthScore(data, ym, today);
  const range3 = { from: monthStart(addMonthsYM(ym, -2)), to: monthEnd(ym) };
  const thisMonth = { from: monthStart(ym), to: monthEnd(ym) };
  const taxYear = data.settings.taxYear;
  const tax = taxYearSummary(taxYear, data.taxCategories, data.taxRecords, data.receipts);
  const subs = data.subscriptions.filter((s) => s.status === "active");
  const essentialMonthly = round2(o.commitments.monthlyEquivalent + o.subscriptions.monthly + avg3.expenses);

  const context = {
    generated_for: profile.name,
    today,
    currency: `${profile.currency} (Malaysian Ringgit, written RM)`,
    basis_notes: [
      "Cash flow for a month = recorded income − recorded expense transactions − commitments − subscriptions.",
      "Commitments and subscriptions are counted on a reserve basis: each month carries the monthly equivalent of every recurring item (an annual RM2,400 policy counts RM200 a month). One-time commitments count in their due month.",
      "Total savings = the 'other savings' balance entered in Settings + current balances of all goals. It is a figure the user maintains, not a bank feed.",
      "The current month is still in progress, so its figures are partial.",
      "Anything under a key starting with 'estimate_' is a projection calculated from history, not a recorded figure.",
    ],
    current_month: {
      month: monthLabel(ym, true),
      status: "in progress — partial data",
      recorded_income: rm(o.month.income),
      recorded_expenses: rm(o.month.expenses),
      commitments_reserved: rm(o.month.commitments),
      subscriptions: rm(o.month.subscriptions),
      net_after_everything: rm(o.month.net),
      savings_rate_pct: o.month.savingsRate === null ? null : round2(o.month.savingsRate),
      share_of_income_committed_pct: o.committedShare === null ? null : round2(o.committedShare),
      share_of_income_committed_basis: o.incomePending
        ? "typical monthly income (average of the last complete months), because most of this month's income has not been recorded yet"
        : "this month's recorded income",
      typical_monthly_income: o.typicalIncomeMonths ? { average: rm(o.typicalIncome), complete_months_averaged: o.typicalIncomeMonths } : null,
      income_mostly_not_yet_recorded: o.incomePending,
    },
    monthly_history: series.map((m) => ({
      month: m.ym,
      income: rm(m.income),
      expenses: rm(m.expenses),
      commitments: rm(m.commitments),
      subscriptions: rm(m.subscriptions),
      net: rm(m.net),
      savings_rate_pct: m.savingsRate === null ? null : round2(m.savingsRate),
    })),
    averages_last_3_complete_months: { months_with_data: avg3.months, income: rm(avg3.income), recorded_expenses: rm(avg3.expenses) },
    spending_by_category_this_month: categoryBreakdown(data.expenses, thisMonth).map((c) => ({ category: c.category, amount: c.amount, transactions: c.count })),
    spending_by_category_last_3_months: categoryBreakdown(data.expenses, range3).map((c) => ({
      category: c.category,
      total: c.amount,
      share_pct: round2(c.share),
      transactions: c.count,
    })),
    income_by_category_last_3_months: incomeBreakdown(data.incomes, range3).map((c) => ({ category: c.category, total: c.amount, share_pct: round2(c.share) })),
    largest_expenses_last_3_months: data.expenses
      .filter((e) => e.date >= range3.from && e.date <= range3.to)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 15)
      .map((e) => ({ date: e.date, name: e.name, merchant: e.merchant || undefined, category: e.category, amount: e.amount })),
    unusual_spending_this_month: unusualSpending(data.expenses, ym).map((u) => ({ what: u.title, detail: u.detail })),
    commitments: {
      totals: (() => {
        const t = commitmentTotals(data.commitments);
        return {
          billed_monthly_total: t.monthlyBilled,
          yearly_cost_of_non_monthly_items: t.periodicAnnual,
          monthly_equivalent_of_all: t.monthlyEquivalent,
          yearly_cost_of_all: t.annualTotal,
          debt_repayments_monthly: t.debtMonthly,
        };
      })(),
      items: data.commitments
        .filter((c) => c.active)
        .map((c) => {
          const due = commitmentDue(c, data.payments, today);
          return {
            name: c.name,
            category: c.category,
            amount: c.amount,
            frequency: frequencyLabel(c.frequency, c.customMonths),
            monthly_equivalent: c.frequency === "once" ? null : monthlyEquivalent(c.amount, c.frequency, c.customMonths),
            yearly_cost: c.frequency === "once" ? null : annualCost(c.amount, c.frequency, c.customMonths),
            next_due: due.due,
            status: due.status,
            payment_method: c.paymentMethod || undefined,
            ends: c.endDate ?? undefined,
          };
        }),
    },
    subscriptions: {
      totals: (() => {
        const t = subscriptionTotals(data.subscriptions);
        return { monthly_cost: t.monthly, yearly_cost: t.annual, active_count: t.activeCount };
      })(),
      items: subs.map((s) => ({
        name: s.name,
        provider: s.provider || undefined,
        category: s.category,
        price: s.price,
        billing: s.billingCycle,
        monthly_equivalent: subscriptionMonthly(s),
        yearly_cost: subscriptionAnnual(s),
        next_renewal: nextRenewal(s, today),
        usage_as_marked_by_user: s.usage,
      })),
      rule_based_findings: analyseSubscriptions(data.subscriptions, avg3.income || o.month.income).map((f) => ({
        finding: f.title,
        detail: f.detail,
        estimate_yearly_saving: f.potentialAnnualSaving,
      })),
    },
    upcoming_payments_next_60_days: upcomingPayments(data, today, 60).map((p) => ({
      name: p.name,
      type: p.kind,
      amount: p.amount,
      due: p.due,
      days_until: p.daysUntil,
      status: p.status,
    })),
    budgets_this_month: budgetStatuses(data, ym).map((b) => ({
      category: b.budget.category,
      budget: b.budget.amount,
      spent: b.spent,
      remaining: b.remaining,
      used_pct: round2(Math.min(b.used, 999)),
    })),
    savings_and_goals: {
      total_savings: o.totalSavings,
      other_savings_entered_in_settings: data.settings.otherSavings,
      emergency_fund_target_months: data.settings.emergencyFundMonths,
      estimate_essential_monthly_outgoings: essentialMonthly,
      estimate_emergency_fund_target: round2(essentialMonthly * data.settings.emergencyFundMonths),
      goals: data.goals.map((g) => {
        const p = goalPlan(g, today);
        return {
          name: g.name,
          type: g.type,
          target: g.targetAmount,
          saved: g.currentAmount,
          progress_pct: round2(p.progress),
          target_date: g.targetDate,
          planned_monthly_contribution: g.monthlyContribution,
          required_monthly_to_hit_target_date: p.requiredMonthly,
          status: p.status,
        };
      }),
    },
    financial_health_score: {
      score: health.score,
      band: health.bandLabel,
      based_on_months: health.basisMonths,
      factors: health.factors.map((f) => ({ factor: f.label, score: f.score, measured: f.value, benchmark: f.benchmark, weight_pct: f.weight })),
    },
    estimate_yearly_expenses: {
      value: o.estimatedYearlyExpenses,
      method: `average recorded monthly expenses over ${o.estimateBasisMonths} month(s) × 12, plus yearly cost of current commitments and subscriptions`,
    },
    tax_relief: {
      assessment_year: taxYear,
      caution: "Relief limits are configurable entries in the app and may not match the gazetted LHDN figures. Eligibility is never confirmed by the app.",
      total_recorded: tax.totalSpent,
      counted_towards_relief_after_limits: tax.totalEligible,
      by_status: { confirmed: tax.totalConfirmed, potentially_eligible: tax.totalPotential, needs_verification: tax.totalNeedsVerification },
      categories: tax.categories
        .filter((c) => c.totalSpent > 0 || (!c.category.automatic && c.category.limitAmount !== null))
        .map((c) => ({
          category: c.category.name,
          code: c.category.code,
          limit: c.category.limitAmount,
          limit_verified_by_user: c.category.verified,
          recorded: c.totalSpent,
          remaining_allowance: c.remaining,
          records_without_receipt: c.missingReceipts,
        })),
    },
    data_coverage: {
      income_records: data.incomes.length,
      expense_records: data.expenses.length,
      earliest_record: [...data.incomes.map((i) => i.date), ...data.expenses.map((e) => e.date)].sort()[0] ?? null,
      contains_demo_data: [...data.incomes, ...data.expenses, ...data.commitments, ...data.subscriptions].some((r) => r.isDemo),
    },
  };
  return JSON.stringify(context, null, 1);
}

export type InsightType =
  | "monthly_review"
  | "savings_plan"
  | "emergency_fund"
  | "debt_strategy"
  | "spending_optimization"
  | "annual_projection"
  | "affordability"
  | "budget_recommendations"
  | "subscription_review";

export const INSIGHT_TYPES: { type: InsightType; title: string; description: string }[] = [
  { type: "monthly_review", title: "Monthly financial review", description: "Income, spending, savings, changes from the month before, concerns and next steps." },
  { type: "savings_plan", title: "Monthly savings plan", description: "A realistic monthly saving target and where the money can come from." },
  { type: "emergency_fund", title: "Emergency fund target", description: "How big your safety net should be and how to build it." },
  { type: "debt_strategy", title: "Debt reduction strategy", description: "An order of attack for loans and credit cards based on your commitments." },
  { type: "spending_optimization", title: "Spending optimisation plan", description: "Where spending can be trimmed with the least pain." },
  { type: "annual_projection", title: "Annual financial projection", description: "Where the next twelve months are heading if nothing changes." },
  { type: "affordability", title: "Purchase affordability analysis", description: "Whether a specific purchase fits your cash flow and savings." },
  { type: "budget_recommendations", title: "Budget recommendations", description: "Budget levels that match how you actually spend." },
  { type: "subscription_review", title: "Subscription review", description: "Unused, overlapping or expensive subscriptions and what cancelling would save." },
];

/** The task prompt for each generated insight. Figures come from the briefing, never from here. */
export function insightPrompt(type: InsightType, opts: { period?: string; item?: string; price?: number; target?: number; facts?: string }): string {
  const facts = opts.facts ? `\n\nPre-calculated facts for this task (from the app's engine):\n${opts.facts}` : "";
  switch (type) {
    case "monthly_review":
      return `Write my financial review for ${opts.period ? monthLabel(opts.period, true) : "last month"}. Cover, in this order: total income; total expenses (recorded spending, commitments and subscriptions shown separately); what was left over and the savings rate; the highest spending categories; what changed compared with the month before; spending that looks unnecessary or unusual; financial concerns; and three to five specific recommendations for next month. Keep it tight and practical.${facts}`;
    case "savings_plan":
      return `Create a monthly savings plan for me.${opts.target ? ` I would like to save RM ${opts.target.toFixed(2)} every month — tell me honestly whether that is realistic and exactly what would have to change.` : " Recommend a realistic monthly saving amount."} Show the calculation from my real income and outgoings, list which categories could fund it with specific RM amounts, and say how it lines up with my goals.${facts}`;
    case "emergency_fund":
      return `Work out my emergency fund target. Show the calculation from my essential monthly outgoings, compare it with what I have saved today, and give a month-by-month way to close any gap.${facts}`;
    case "debt_strategy":
      return `Give me a debt reduction strategy based on the loans, financing and credit card commitments recorded in my data. I have not recorded interest rates or outstanding balances unless they appear in the data, so do not assume them — say which details you would need, and explain the avalanche and snowball approaches using my actual monthly repayments. Include my debt-to-income position.${facts}`;
    case "spending_optimization":
      return `Create a spending optimisation plan. Identify the categories and specific habits where I can cut back with the least impact, with an RM amount for each and the total monthly saving. Separate easy wins from harder trade-offs.${facts}`;
    case "annual_projection":
      return `Project my finances for the next 12 months if my recent pattern continues. Show expected income, spending, commitments, subscriptions and savings as a small table, flag the months with heavy annual payments, and state every assumption. Make clear the whole projection is an estimate.${facts}`;
    case "affordability":
      return `Can I afford to buy ${opts.item || "this item"}${opts.price ? ` costing RM ${opts.price.toFixed(2)}` : ""}? Analyse it against my monthly surplus, my savings, upcoming annual payments and my goals. Compare paying in full with spreading it over time, show the numbers, and give a clear, honest verdict with any conditions.${facts}`;
    case "budget_recommendations":
      return `Recommend realistic monthly budgets per category based on my spending history. For each one give the suggested RM amount and a one-line reason, comparing it with my current budget where I have one. Finish with the total and how it fits my income.${facts}`;
    case "subscription_review":
      return `Review my subscriptions. Point out any that look unused, any that overlap with each other, any that are expensive for what they are, and any where a cheaper tier or annual billing might make sense. Give the yearly saving for each suggestion and the total. Usage is only what I marked in the app — say so where it matters.${facts}`;
  }
}
