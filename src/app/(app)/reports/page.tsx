"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Info,
  Minus,
  Printer,
  Sheet,
  XCircle,
} from "lucide-react";
import { errorMessage, useAppData } from "@/lib/client/api";
import { exportDoc, type ExportDoc, type ExportFormat, type ExportSection } from "@/lib/client/export";
import { TAX_DISCLAIMER, TAX_STATUSES } from "@/lib/constants";
import { addMonthsYM, formatDate, monthEnd, monthLabel, monthShort, monthStart, monthsBetween, ymOf, type DateRange } from "@/lib/finance/dates";
import { changePct, formatPct, formatRM, round2 } from "@/lib/finance/format";
import { healthTrend } from "@/lib/finance/health";
import { commitmentMonthCost, frequencyLabel, monthlyEquivalent, subscriptionMonthCost, subscriptionMonthly } from "@/lib/finance/recurrence";
import {
  budgetStatuses,
  categoryBreakdown,
  incomeBreakdown,
  inRange,
  monthSeries,
  monthSummary,
  topSlices,
  type BudgetLevel,
  type CategorySlice,
  type Dataset,
  type MonthSummary,
} from "@/lib/finance/summary";
import { taxYearSummary, type TaxYearSummary } from "@/lib/finance/tax";
import { DonutChart } from "@/components/charts/donut-chart";
import { TrendChart, type TrendDatum } from "@/components/charts/trend-chart";
import { AnimatedMoney, AnimatedNumber, FadeIn, ProgressBar } from "@/components/ui/motion";
import { useToast } from "@/components/ui/overlay";
import { Badge, Button, Card, CardHeader, EmptyState, IconButton, Notice, PageHeader, Segmented, Select, cn } from "@/components/ui/primitives";

type Mode = "monthly" | "yearly";

const S = {
  income: "var(--series-1)",
  outflow: "var(--series-2)",
  net: "var(--series-3)",
  expenses: "var(--series-2)",
  commitments: "var(--series-4)",
  subscriptions: "var(--series-5)",
};

const BASIS_NOTE =
  "Commitments and subscriptions are shown on a monthly-equivalent (reserve) basis: each month carries its share of every recurring item, e.g. an annual RM 2,400 policy counts as RM 200 a month. One-time commitments count in the month they fall due.";

// ── Shared calculations ─────────────────────────────────────────────────────
type Totals = { income: number; expenses: number; commitments: number; subscriptions: number; outflow: number; net: number; savingsRate: number | null };

function totalsOf(months: MonthSummary[]): Totals {
  const add = (pick: (m: MonthSummary) => number) => round2(months.reduce((t, m) => t + pick(m), 0));
  const income = add((m) => m.income);
  const expenses = add((m) => m.expenses);
  const commitments = add((m) => m.commitments);
  const subscriptions = add((m) => m.subscriptions);
  const outflow = round2(expenses + commitments + subscriptions);
  const net = round2(income - outflow);
  return { income, expenses, commitments, subscriptions, outflow, net, savingsRate: income > 0 ? (net / income) * 100 : null };
}

function earliestYM(data: Dataset, fallback: string): string {
  let min = fallback;
  for (const i of data.incomes) if (ymOf(i.date) < min) min = ymOf(i.date);
  for (const e of data.expenses) if (ymOf(e.date) < min) min = ymOf(e.date);
  return min;
}

// ── Export builders ─────────────────────────────────────────────────────────
function monthRows(months: MonthSummary[]): ExportSection {
  const t = totalsOf(months);
  return {
    title: "Monthly breakdown",
    description: BASIS_NOTE,
    columns: [
      { key: "month", header: "Month", width: 16 },
      { key: "income", header: "Income (RM)", type: "money" },
      { key: "expenses", header: "Expenses (RM)", type: "money" },
      { key: "commitments", header: "Commitments (RM)", type: "money" },
      { key: "subscriptions", header: "Subscriptions (RM)", type: "money" },
      { key: "outflow", header: "Total outflow (RM)", type: "money" },
      { key: "net", header: "Net cash flow (RM)", type: "money" },
      { key: "rate", header: "Savings rate", type: "percent" },
    ],
    rows: months.map((m) => ({
      month: monthLabel(m.ym),
      income: m.income,
      expenses: m.expenses,
      commitments: m.commitments,
      subscriptions: m.subscriptions,
      outflow: m.outflow,
      net: m.net,
      rate: m.savingsRate === null ? null : round2(m.savingsRate),
    })),
    totals: {
      month: "Total",
      income: t.income,
      expenses: t.expenses,
      commitments: t.commitments,
      subscriptions: t.subscriptions,
      outflow: t.outflow,
      net: t.net,
      rate: t.savingsRate === null ? null : round2(t.savingsRate),
    },
  };
}

function sliceSection(title: string, slices: CategorySlice[]): ExportSection {
  return {
    title,
    columns: [
      { key: "category", header: "Category" },
      { key: "amount", header: "Amount (RM)", type: "money" },
      { key: "share", header: "Share", type: "percent" },
      { key: "count", header: "Transactions", type: "number" },
    ],
    rows: slices.map((s) => ({ category: s.category, amount: s.amount, share: round2(s.share), count: s.count })),
    totals: { category: "Total", amount: round2(slices.reduce((t, s) => t + s.amount, 0)), count: slices.reduce((t, s) => t + s.count, 0) },
  };
}

function recurringSections(data: Dataset, months: string[]): ExportSection[] {
  const commitments = data.commitments
    .map((c) => ({ c, cost: round2(months.reduce((t, m) => t + commitmentMonthCost(c, m), 0)) }))
    .filter((x) => x.cost > 0);
  const subscriptions = data.subscriptions
    .map((s) => ({ s, cost: round2(months.reduce((t, m) => t + subscriptionMonthCost(s, m), 0)) }))
    .filter((x) => x.cost > 0);
  return [
    {
      title: "Commitments",
      description: "Cost in period is the reserve-basis amount counted in this report.",
      columns: [
        { key: "name", header: "Commitment" },
        { key: "category", header: "Category" },
        { key: "frequency", header: "Frequency", width: 18 },
        { key: "amount", header: "Payment (RM)", type: "money" },
        { key: "monthly", header: "Monthly equivalent (RM)", type: "money", width: 22 },
        { key: "cost", header: "Cost in period (RM)", type: "money", width: 20 },
      ],
      rows: commitments.map(({ c, cost }) => ({
        name: c.name,
        category: c.category,
        frequency: frequencyLabel(c.frequency, c.customMonths),
        amount: c.amount,
        monthly: c.frequency === "once" ? null : monthlyEquivalent(c.amount, c.frequency, c.customMonths),
        cost,
      })),
      totals: { name: "Total", cost: round2(commitments.reduce((t, x) => t + x.cost, 0)) },
    },
    {
      title: "Subscriptions",
      columns: [
        { key: "name", header: "Subscription" },
        { key: "provider", header: "Provider" },
        { key: "category", header: "Category" },
        { key: "billing", header: "Billing", width: 14 },
        { key: "price", header: "Price (RM)", type: "money" },
        { key: "monthly", header: "Monthly equivalent (RM)", type: "money", width: 22 },
        { key: "cost", header: "Cost in period (RM)", type: "money", width: 20 },
      ],
      rows: subscriptions.map(({ s, cost }) => ({
        name: s.name,
        provider: s.provider,
        category: s.category,
        billing: s.billingCycle,
        price: s.price,
        monthly: subscriptionMonthly(s),
        cost,
      })),
      totals: { name: "Total", cost: round2(subscriptions.reduce((t, x) => t + x.cost, 0)) },
    },
  ];
}

function transactionSection(data: Dataset, range: DateRange): ExportSection {
  const rows = [
    ...data.incomes
      .filter((i) => inRange(i.date, range))
      .map((i) => ({ date: i.date, type: "Income", description: i.description, category: i.category, party: i.source, method: "", amount: i.amount })),
    ...data.expenses
      .filter((e) => inRange(e.date, range))
      .map((e) => ({ date: e.date, type: "Expense", description: e.name, category: e.category, party: e.merchant, method: e.paymentMethod, amount: e.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return {
    title: "Transactions",
    description: "Recorded income and expense transactions in the period. Commitments and subscriptions are listed separately.",
    columns: [
      { key: "date", header: "Date", type: "date" },
      { key: "type", header: "Type", width: 12 },
      { key: "description", header: "Description", width: 34 },
      { key: "category", header: "Category" },
      { key: "party", header: "Source / merchant" },
      { key: "method", header: "Payment method", width: 18 },
      { key: "amount", header: "Amount (RM)", type: "money" },
    ],
    rows,
  };
}

function taxSection(tax: TaxYearSummary): ExportSection {
  return {
    title: "Tax relief summary",
    description: `Assessment year ${tax.year}. ${TAX_DISCLAIMER}`,
    columns: [
      { key: "category", header: "Relief category", width: 38 },
      { key: "limit", header: "Limit (RM)", type: "money" },
      { key: "recorded", header: "Recorded (RM)", type: "money" },
      { key: "confirmed", header: "Confirmed (RM)", type: "money" },
      { key: "potential", header: "Potential (RM)", type: "money" },
      { key: "verify", header: "Needs verification (RM)", type: "money", width: 22 },
      { key: "eligible", header: "Counted towards relief (RM)", type: "money", width: 24 },
      { key: "remaining", header: "Remaining allowance (RM)", type: "money", width: 24 },
    ],
    rows: tax.categories.map((c) => ({
      category: c.category.name,
      limit: c.category.limitAmount,
      recorded: c.totalSpent,
      confirmed: c.confirmed,
      potential: c.potential,
      verify: c.needsVerification,
      eligible: c.eligible,
      remaining: c.remaining,
    })),
    totals: {
      category: "Total",
      recorded: tax.totalSpent,
      confirmed: tax.totalConfirmed,
      potential: tax.totalPotential,
      verify: tax.totalNeedsVerification,
      eligible: tax.totalEligible,
    },
  };
}

function summarySection(t: Totals, extra: [string, number | string | null][] = []): ExportSection {
  return {
    title: "Summary",
    columns: [
      { key: "metric", header: "Metric", width: 36 },
      { key: "value", header: "Amount (RM)", type: "money", width: 20 },
      { key: "note", header: "Note", width: 40 },
    ],
    rows: [
      { metric: "Income", value: t.income },
      { metric: "Expenses (recorded transactions)", value: t.expenses },
      { metric: "Commitments", value: t.commitments, note: "Monthly-equivalent basis" },
      { metric: "Subscriptions", value: t.subscriptions, note: "Monthly-equivalent basis" },
      { metric: "Total outflow", value: t.outflow },
      { metric: "Net cash flow", value: t.net, note: "Income − total outflow" },
      { metric: "Savings rate", value: null, note: t.savingsRate === null ? "No income recorded" : `${t.savingsRate.toFixed(1)}% of income` },
      ...extra.map(([metric, v]) => (typeof v === "number" ? { metric, value: v } : { metric, value: null, note: v ?? "" })),
    ],
  };
}

// ── Small display pieces ────────────────────────────────────────────────────
function Delta({ current, previous, goodWhenUp, label }: { current: number; previous: number | null; goodWhenUp: boolean; label: string }) {
  if (previous === null) return null;
  const change = changePct(current, previous);
  if (change === null) return <span className="text-[11.5px] text-ink-3">No {label} figure to compare</span>;
  const flat = Math.abs(change) < 0.5;
  const up = change > 0;
  const good = flat ? null : up === goodWhenUp;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-3">
      <Badge tone={good === null ? "neutral" : good ? "good" : "warning"} icon={<Icon className="size-3" />}>
        {flat ? "No change" : `${up ? "+" : "−"}${Math.abs(change).toFixed(change >= 1000 || change <= -1000 ? 0 : 1)}%`}
      </Badge>
      vs {label}
    </span>
  );
}

function StatTile({
  label,
  value,
  kind = "money",
  previous = null,
  previousLabel = "previous month",
  goodWhenUp = true,
  hint,
  accent,
  delay = 0,
}: {
  label: string;
  value: number | null;
  kind?: "money" | "percent";
  previous?: number | null;
  previousLabel?: string;
  goodWhenUp?: boolean;
  hint?: ReactNode;
  accent?: "emerald" | "gold";
  delay?: number;
}) {
  return (
    <FadeIn delay={delay}>
      <Card className="h-full">
        <p className="text-[12.5px] font-medium text-ink-2">{label}</p>
        <p
          className={cn(
            "mt-2 text-[24px] font-semibold leading-none tracking-tight",
            accent === "gold" ? "text-gradient-gold" : accent === "emerald" ? "text-emerald-bright" : "text-ink",
          )}
        >
          {value === null ? "—" : kind === "money" ? <AnimatedMoney value={value} decimals={false} /> : <AnimatedNumber value={value} format={(n) => `${n.toFixed(1)}%`} />}
        </p>
        <div className="mt-3 flex flex-col gap-1.5">
          {value !== null && <Delta current={value} previous={previous} goodWhenUp={goodWhenUp} label={previousLabel} />}
          {hint && <p className="text-[12px] leading-snug text-ink-3">{hint}</p>}
        </div>
      </Card>
    </FadeIn>
  );
}

function BarList({ slices, color, empty }: { slices: CategorySlice[]; color: string; empty: string }) {
  if (!slices.length) return <p className="py-8 text-center text-[13px] text-ink-3">{empty}</p>;
  const max = Math.max(...slices.map((s) => s.amount));
  return (
    <ul className="flex flex-col gap-3.5">
      {slices.map((s) => (
        <li key={s.category}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-ink">{s.category}</span>
            <span className="shrink-0 text-ink-3">
              <span className="tnum font-medium text-ink">{formatRM(s.amount, { decimals: false })}</span> · {formatPct(s.share)}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-glass-strong">
            <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${max > 0 ? (s.amount / max) * 100 : 0}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const budgetLook: Record<BudgetLevel, { tone: "emerald" | "warning" | "critical"; badge: "good" | "warning" | "critical"; label: string; icon: ReactNode }> = {
  ok: { tone: "emerald", badge: "good", label: "Within budget", icon: <CheckCircle2 className="size-3" /> },
  warn75: { tone: "warning", badge: "warning", label: "75% used", icon: <AlertTriangle className="size-3" /> },
  warn90: { tone: "warning", badge: "warning", label: "90% used", icon: <AlertTriangle className="size-3" /> },
  over: { tone: "critical", badge: "critical", label: "Over budget", icon: <XCircle className="size-3" /> },
};

function cashFlowData(months: MonthSummary[], withYear: boolean): TrendDatum[] {
  return months.map((m) => ({ label: withYear ? monthLabel(m.ym) : monthShort(m.ym), income: m.income, outflow: m.outflow, net: m.net }));
}

const cashFlowSeries = [
  { key: "income", label: "Income", color: S.income, type: "bar" as const },
  { key: "outflow", label: "Total outflow", color: S.outflow, type: "bar" as const },
  { key: "net", label: "Net cash flow", color: S.net, type: "line" as const },
];

function SectionNote({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 flex items-start gap-2 text-[12px] leading-relaxed text-ink-3">
      <Info className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// ── Monthly report ──────────────────────────────────────────────────────────
function MonthlyReport({ data, ym, partial }: { data: Dataset; ym: string; partial: boolean }) {
  const v = useMemo(() => {
    const range = { from: monthStart(ym), to: monthEnd(ym) };
    const month = monthSummary(data, ym);
    const previous = monthSummary(data, addMonthsYM(ym, -1));
    const hasPrevious = previous.income > 0 || previous.expenses > 0;
    const trailing = monthSeries(data, addMonthsYM(ym, -11), ym);
    const firstWithData = trailing.findIndex((m) => m.income > 0 || m.expenses > 0);
    const shown = trailing.slice(Math.max(0, Math.min(firstWithData < 0 ? 6 : firstWithData, 6)));
    const spending = categoryBreakdown(data.expenses, range);
    const income = incomeBreakdown(data.incomes, range);
    const goalSaved = round2(data.goalContributions.filter((c) => ymOf(c.date) === ym).reduce((t, c) => t + c.amount, 0));
    const top = data.expenses
      .filter((e) => inRange(e.date, range))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);
    return { month, previous, hasPrevious, shown, spending, income, goalSaved, top, budgets: budgetStatuses(data, ym) };
  }, [data, ym]);
  const { month, previous, hasPrevious } = v;
  const prev = (n: number) => (hasPrevious ? n : null);
  const empty = month.income === 0 && month.expenses === 0;

  return (
    <div className="flex flex-col gap-5">
      {empty && (
        <Notice tone="info" icon={<Info className="size-[18px]" />} title={`No income or expenses recorded for ${monthLabel(ym, true)}`}>
          Commitments and subscriptions still appear because they are counted every month they are active.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatTile label="Income" value={month.income} previous={prev(previous.income)} accent="emerald" />
        <StatTile label="Expenses" value={month.expenses} previous={prev(previous.expenses)} goodWhenUp={false} delay={0.04} hint="Recorded expense transactions" />
        <StatTile label="Commitments" value={month.commitments} previous={prev(previous.commitments)} goodWhenUp={false} delay={0.08} hint="Monthly-equivalent basis" />
        <StatTile label="Subscriptions" value={month.subscriptions} previous={prev(previous.subscriptions)} goodWhenUp={false} delay={0.12} hint="Monthly-equivalent basis" />
        <StatTile
          label="Savings rate"
          kind="percent"
          value={month.savingsRate}
          delay={0.16}
          accent="gold"
          hint={
            <>
              {month.savingsRate === null ? "No income recorded, so no rate can be calculated. " : `${formatRM(Math.max(0, month.net), { decimals: false })} of income left after all outgoings. `}
              {v.goalSaved > 0 && `${formatRM(v.goalSaved, { decimals: false })} was added to goals.`}
            </>
          }
        />
        <StatTile label="Net cash flow" value={month.net} previous={prev(previous.net)} delay={0.2} hint="Income − expenses − commitments − subscriptions" />
      </div>

      <FadeIn delay={0.1}>
        <Card>
          <CardHeader title="Cash flow" subtitle={`Income against total outflow for the ${v.shown.length} months ending ${monthLabel(ym, true)}`} />
          <TrendChart data={cashFlowData(v.shown, true)} series={cashFlowSeries} zeroLine height={300} />
          <SectionNote>{BASIS_NOTE}</SectionNote>
        </Card>
      </FadeIn>

      <div className="grid gap-5 xl:grid-cols-2">
        <FadeIn delay={0.14}>
          <Card className="h-full">
            <CardHeader title="Spending breakdown" subtitle="Recorded expenses by category" />
            <DonutChart
              slices={topSlices(v.spending).map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} transaction${s.count === 1 ? "" : "s"}` }))}
              totalLabel="Total spent"
              empty="No expenses recorded this month"
            />
          </Card>
        </FadeIn>
        <FadeIn delay={0.18}>
          <Card className="h-full">
            <CardHeader title="Income by category" subtitle="Where this month's income came from" />
            <BarList slices={v.income} color={S.income} empty="No income recorded this month" />
          </Card>
        </FadeIn>
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        <FadeIn delay={0.2} className="xl:col-span-3">
          <Card className="h-full">
            <CardHeader title="Largest expenses" subtitle="The ten biggest transactions of the month" />
            {v.top.length ? (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[460px] text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] text-ink-3">
                      <th className="py-2 pr-3 font-medium">Date</th>
                      <th className="py-2 pr-3 font-medium">Expense</th>
                      <th className="py-2 pr-3 font-medium">Category</th>
                      <th className="py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.top.map((e) => (
                      <tr key={e.id} className="border-b border-line/60 last:border-0">
                        <td className="whitespace-nowrap py-2.5 pr-3 text-ink-2">{formatDate(e.date, { year: false })}</td>
                        <td className="max-w-[220px] py-2.5 pr-3">
                          <span className="block truncate text-ink">{e.name}</span>
                          {e.merchant && <span className="block truncate text-[12px] text-ink-3">{e.merchant}</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-ink-2">{e.category}</td>
                        <td className="tnum whitespace-nowrap py-2.5 text-right font-medium text-ink">{formatRM(e.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-8 text-center text-[13px] text-ink-3">No expenses recorded this month</p>
            )}
          </Card>
        </FadeIn>
        <FadeIn delay={0.24} className="xl:col-span-2">
          <Card className="h-full">
            <CardHeader
              title="Budget performance"
              subtitle="Spending against each category budget"
              action={
                <Link href="/budgets" className="no-print text-[12.5px] font-medium text-emerald-bright hover:underline">
                  Manage
                </Link>
              }
            />
            {v.budgets.length ? (
              <ul className="flex flex-col gap-4">
                {v.budgets.map((b) => {
                  const look = budgetLook[b.level];
                  return (
                    <li key={b.budget.id}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-[13px] text-ink">{b.budget.category}</span>
                        <Badge tone={look.badge} icon={look.icon}>
                          {look.label}
                        </Badge>
                      </div>
                      <ProgressBar value={b.used} tone={look.tone} label={`${b.budget.category} budget used`} />
                      <p className="mt-1.5 text-[12px] text-ink-3">
                        <span className="tnum text-ink-2">{formatRM(b.spent, { decimals: false })}</span> of {formatRM(b.budget.amount, { decimals: false })} ·{" "}
                        {b.remaining >= 0 ? `${formatRM(b.remaining, { decimals: false })} left` : `${formatRM(-b.remaining, { decimals: false })} over`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-8 text-center text-[13px] text-ink-3">No budgets have been set up yet.</p>
            )}
            {v.budgets.length > 0 && <SectionNote>Budgets are your current monthly allocations{partial ? "; this month is still in progress." : ", applied to this month's spending."}</SectionNote>}
          </Card>
        </FadeIn>
      </div>
    </div>
  );
}

// ── Yearly report ───────────────────────────────────────────────────────────
function YearlyReport({ data, year, months, partial, today }: { data: Dataset; year: number; months: string[]; partial: boolean; today: string }) {
  const v = useMemo(() => {
    const range = { from: monthStart(months[0]), to: monthEnd(months[months.length - 1]) };
    const series = months.map((m) => monthSummary(data, m));
    const totals = totalsOf(series);
    const prevMonths = months.map((m) => addMonthsYM(m, -12));
    const prevSeries = prevMonths.map((m) => monthSummary(data, m));
    const hasPrevious = prevSeries.some((m) => m.income > 0 || m.expenses > 0);
    let running = 0;
    const cumulative = series.map((m) => ({ label: monthShort(m.ym), saved: (running = round2(running + m.net)) }));
    const health = healthTrend(data, months[months.length - 1], months.length, today).map((h) => ({ label: monthShort(h.ym), score: h.score }));
    return {
      series,
      totals,
      previous: hasPrevious ? totalsOf(prevSeries) : null,
      cumulative,
      health,
      spending: categoryBreakdown(data.expenses, range),
      income: incomeBreakdown(data.incomes, range),
      tax: taxYearSummary(year, data.taxCategories, data.taxRecords, data.receipts),
    };
  }, [data, year, months, today]);
  const { totals, previous, tax } = v;
  const prevLabel = partial ? `same months of ${year - 1}` : String(year - 1);
  const taxTop = tax.categories.filter((c) => c.totalSpent > 0).sort((a, b) => b.totalSpent - a.totalSpent).slice(0, 6);
  const statusAmounts: Record<string, number> = { confirmed: tax.totalConfirmed, potential: tax.totalPotential, needs_verification: tax.totalNeedsVerification };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatTile label="Annual income" value={totals.income} previous={previous?.income ?? null} previousLabel={prevLabel} accent="emerald" />
        <StatTile label="Annual expenditure" value={totals.outflow} previous={previous?.outflow ?? null} previousLabel={prevLabel} goodWhenUp={false} delay={0.04} hint="Expenses + commitments + subscriptions" />
        <StatTile label="Total commitments" value={totals.commitments} previous={previous?.commitments ?? null} previousLabel={prevLabel} goodWhenUp={false} delay={0.08} hint="Monthly-equivalent basis" />
        <StatTile label="Total subscriptions" value={totals.subscriptions} previous={previous?.subscriptions ?? null} previousLabel={prevLabel} goodWhenUp={false} delay={0.12} hint="Monthly-equivalent basis" />
        <StatTile label="Savings growth" value={totals.net} previous={previous?.net ?? null} previousLabel={prevLabel} delay={0.16} accent="gold" hint="Net cash flow accumulated over the year" />
        <StatTile label="Savings rate" kind="percent" value={totals.savingsRate} delay={0.2} hint={`Recorded expenses alone: ${formatRM(totals.expenses, { decimals: false })}`} />
      </div>

      <FadeIn delay={0.1}>
        <Card>
          <CardHeader title="Cash flow analysis" subtitle={`Income against total outflow, month by month, ${year}`} />
          <TrendChart data={cashFlowData(v.series, false)} series={cashFlowSeries} zeroLine height={300} />
          <SectionNote>{BASIS_NOTE}</SectionNote>
        </Card>
      </FadeIn>

      <div className="grid gap-5 xl:grid-cols-2">
        <FadeIn delay={0.12}>
          <Card className="h-full">
            <CardHeader title="Income trend" subtitle="Recorded income per month" />
            <TrendChart
              data={v.series.map((m) => ({ label: monthShort(m.ym), income: m.income }))}
              series={[{ key: "income", label: "Income", color: S.income, type: "area" }]}
              height={240}
            />
          </Card>
        </FadeIn>
        <FadeIn delay={0.14}>
          <Card className="h-full">
            <CardHeader title="Savings growth" subtitle="Cumulative net cash flow since January" />
            <TrendChart
              data={v.cumulative}
              series={[{ key: "saved", label: "Cumulative net cash flow", color: S.net, type: "area" }]}
              zeroLine
              height={240}
            />
          </Card>
        </FadeIn>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <FadeIn delay={0.16}>
          <Card className="h-full">
            <CardHeader title="Where the outflow went" subtitle="Expenses, commitments and subscriptions per month" />
            <TrendChart
              data={v.series.map((m) => ({ label: monthShort(m.ym), expenses: m.expenses, commitments: m.commitments, subscriptions: m.subscriptions }))}
              series={[
                { key: "expenses", label: "Expenses", color: S.expenses, type: "bar", stackId: "out" },
                { key: "commitments", label: "Commitments", color: S.commitments, type: "bar", stackId: "out" },
                { key: "subscriptions", label: "Subscriptions", color: S.subscriptions, type: "bar", stackId: "out" },
              ]}
              height={260}
            />
          </Card>
        </FadeIn>
        <FadeIn delay={0.18}>
          <Card className="h-full">
            <CardHeader title="Spending by category" subtitle={`Recorded expenses for ${year}`} />
            <DonutChart
              slices={topSlices(v.spending).map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} transaction${s.count === 1 ? "" : "s"}` }))}
              totalLabel="Total spent"
              empty="No expenses recorded this year"
            />
          </Card>
        </FadeIn>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <FadeIn delay={0.2}>
          <Card className="h-full">
            <CardHeader title="Financial health score trend" subtitle="Score out of 100 at the end of each month" />
            <TrendChart
              data={v.health}
              series={[{ key: "score", label: "Health score", color: S.income, type: "line" }]}
              format="score"
              domain={[0, 100]}
              height={240}
              emptyLabel="Not enough recorded data to score these months"
            />
            <SectionNote>The score weighs savings, debt, commitments, spending pattern, emergency fund, subscriptions and cash-flow stability. Months without enough data are left blank.</SectionNote>
          </Card>
        </FadeIn>
        <FadeIn delay={0.22}>
          <Card className="h-full">
            <CardHeader title="Income by category" subtitle={`Sources of income in ${year}`} />
            <BarList slices={v.income} color={S.income} empty="No income recorded this year" />
          </Card>
        </FadeIn>
      </div>

      <FadeIn delay={0.24}>
        <Card>
          <CardHeader
            title={`Tax relief summary — assessment year ${year}`}
            subtitle="Expenses you have recorded against relief categories"
            action={
              <Link href="/tax" className="no-print text-[12.5px] font-medium text-emerald-bright hover:underline">
                Open Tax Manager
              </Link>
            }
          />
          {tax.categories.length === 0 ? (
            <EmptyState title={`No relief categories set up for ${year}`} description="Add this assessment year in the Tax Manager to track reliefs for it." />
          ) : (
            <div className="grid gap-6 lg:grid-cols-5">
              <div className="flex flex-col gap-3 lg:col-span-2">
                <div className="rounded-2xl border border-line bg-glass p-4">
                  <p className="text-[12px] text-ink-3">Total recorded</p>
                  <p className="mt-1 text-[22px] font-semibold tracking-tight text-ink">{formatRM(tax.totalSpent)}</p>
                  <p className="mt-2 text-[12px] text-ink-3">Counted towards relief after limits</p>
                  <p className="mt-0.5 text-[17px] font-semibold tracking-tight text-gradient-gold">{formatRM(tax.totalEligible)}</p>
                </div>
                <ul className="flex flex-col gap-2">
                  {TAX_STATUSES.map((s) => (
                    <li key={s.value} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-glass px-3.5 py-2.5 text-[13px]">
                      <span className="flex items-center gap-2 text-ink-2">
                        {s.value === "confirmed" ? (
                          <CheckCircle2 className="size-4 text-good" />
                        ) : s.value === "potential" ? (
                          <Info className="size-4 text-info" />
                        ) : (
                          <AlertTriangle className="size-4 text-warning" />
                        )}
                        {s.label}
                      </span>
                      <span className="tnum font-medium text-ink">{formatRM(statusAmounts[s.value] ?? 0)}</span>
                    </li>
                  ))}
                </ul>
                {tax.unverifiedLimits > 0 && (
                  <p className="text-[12px] leading-relaxed text-warning">
                    {tax.unverifiedLimits} relief limit{tax.unverifiedLimits === 1 ? " has" : "s have"} not been verified against LHDN guidance.
                  </p>
                )}
              </div>
              <div className="lg:col-span-3">
                {taxTop.length ? (
                  <ul className="flex flex-col gap-4">
                    {taxTop.map((c) => (
                      <li key={c.category.id}>
                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="min-w-0 truncate text-ink">{c.category.name}</span>
                          <span className="shrink-0 text-ink-3">
                            <span className="tnum font-medium text-ink">{formatRM(c.totalSpent, { decimals: false })}</span>
                            {c.category.limitAmount !== null && ` of ${formatRM(c.category.limitAmount, { decimals: false })}`}
                          </span>
                        </div>
                        {c.utilised !== null ? (
                          <ProgressBar value={c.utilised} tone="gold" label={`${c.category.name} relief used`} />
                        ) : (
                          <p className="text-[12px] text-ink-3">No fixed limit configured</p>
                        )}
                        {c.overLimit > 0 && <p className="mt-1 text-[12px] text-ink-3">{formatRM(c.overLimit, { decimals: false })} recorded above the limit earns no further relief.</p>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-8 text-center text-[13px] text-ink-3">No tax-related expenses recorded for {year} yet.</p>
                )}
                {tax.unused.length > 0 && (
                  <p className="mt-4 text-[12px] leading-relaxed text-ink-3">
                    {tax.unused.length} relief categor{tax.unused.length === 1 ? "y has" : "ies have"} nothing recorded yet.
                  </p>
                )}
              </div>
            </div>
          )}
          <p className="mt-5 border-t border-line pt-4 text-[12px] leading-relaxed text-ink-3">{TAX_DISCLAIMER}</p>
        </Card>
      </FadeIn>

      <FadeIn delay={0.26}>
        <Card>
          <CardHeader title="Month by month" subtitle={partial ? `${year} to date` : `All of ${year}`} />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-ink-3">
                  <th className="py-2 pr-3 font-medium">Month</th>
                  <th className="py-2 pl-3 text-right font-medium">Income</th>
                  <th className="py-2 pl-3 text-right font-medium">Expenses</th>
                  <th className="py-2 pl-3 text-right font-medium">Commitments</th>
                  <th className="py-2 pl-3 text-right font-medium">Subscriptions</th>
                  <th className="py-2 pl-3 text-right font-medium">Net cash flow</th>
                  <th className="py-2 pl-3 text-right font-medium">Savings rate</th>
                </tr>
              </thead>
              <tbody>
                {v.series.map((m) => (
                  <tr key={m.ym} className="border-b border-line/60">
                    <td className="py-2.5 pr-3 text-ink-2">{monthLabel(m.ym, true)}</td>
                    <td className="tnum py-2.5 pl-3 text-right text-ink">{formatRM(m.income)}</td>
                    <td className="tnum py-2.5 pl-3 text-right text-ink">{formatRM(m.expenses)}</td>
                    <td className="tnum py-2.5 pl-3 text-right text-ink">{formatRM(m.commitments)}</td>
                    <td className="tnum py-2.5 pl-3 text-right text-ink">{formatRM(m.subscriptions)}</td>
                    <td className="tnum py-2.5 pl-3 text-right font-medium text-ink">{formatRM(m.net)}</td>
                    <td className="tnum py-2.5 pl-3 text-right text-ink-2">{formatPct(m.savingsRate, 1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold text-ink">
                  <td className="py-3 pr-3">Total</td>
                  <td className="tnum py-3 pl-3 text-right">{formatRM(totals.income)}</td>
                  <td className="tnum py-3 pl-3 text-right">{formatRM(totals.expenses)}</td>
                  <td className="tnum py-3 pl-3 text-right">{formatRM(totals.commitments)}</td>
                  <td className="tnum py-3 pl-3 text-right">{formatRM(totals.subscriptions)}</td>
                  <td className="tnum py-3 pl-3 text-right">{formatRM(totals.net)}</td>
                  <td className="tnum py-3 pl-3 text-right">{formatPct(totals.savingsRate, 1)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      </FadeIn>
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function ReportsPage() {
  const app = useAppData().data!;
  const toast = useToast();
  const data = app.data;
  const currentYM = ymOf(app.today);
  const currentYear = Number(currentYM.slice(0, 4));
  const firstYM = useMemo(() => earliestYM(data, currentYM), [data, currentYM]);

  const [mode, setMode] = useState<Mode>("monthly");
  const [ym, setYm] = useState(currentYM);
  const [year, setYear] = useState(currentYear);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const monthOptions = useMemo(() => monthsBetween(firstYM, currentYM).reverse(), [firstYM, currentYM]);
  const yearOptions = useMemo(() => {
    const out: number[] = [];
    for (let y = currentYear; y >= Number(firstYM.slice(0, 4)); y--) out.push(y);
    return out;
  }, [firstYM, currentYear]);
  const yearMonths = useMemo(() => monthsBetween(`${year}-01`, year === currentYear ? currentYM : `${year}-12`), [year, currentYear, currentYM]);

  const partial = mode === "monthly" ? ym === currentYM : year === currentYear;
  const periodLabel = mode === "monthly" ? monthLabel(ym, true) : String(year);

  function buildDoc(): ExportDoc {
    const generatedNotes = [BASIS_NOTE, "All amounts are in Malaysian Ringgit (RM) and come from the records entered in the app."];
    if (app.hasDemoData) generatedNotes.push("This report includes DEMO DATA loaded for preview purposes.");
    if (mode === "monthly") {
      const range = { from: monthStart(ym), to: monthEnd(ym) };
      const month = monthSummary(data, ym);
      const trailing = monthSeries(data, addMonthsYM(ym, -11), ym);
      const goalSaved = round2(data.goalContributions.filter((c) => ymOf(c.date) === ym).reduce((t, c) => t + c.amount, 0));
      if (partial) generatedNotes.unshift(`${monthLabel(ym, true)} is still in progress — figures are partial as of ${formatDate(app.today)}.`);
      return {
        filename: `drazren-finance-monthly-report-${ym}`,
        title: `Monthly financial report — ${monthLabel(ym, true)}`,
        subtitle: `Prepared for ${app.user.name}`,
        meta: [
          ["Period", `${formatDate(range.from)} – ${formatDate(range.to)}`],
          ["Status", partial ? "In progress (partial)" : "Complete month"],
        ],
        notes: generatedNotes,
        sections: [
          summarySection(totalsOf([month]), [["Added to goals", goalSaved]]),
          { ...monthRows(trailing), title: "Monthly breakdown (trailing 12 months)" },
          sliceSection("Spending by category", categoryBreakdown(data.expenses, range)),
          sliceSection("Income by category", incomeBreakdown(data.incomes, range)),
          ...recurringSections(data, [ym]),
          transactionSection(data, range),
        ],
      };
    }
    const range = { from: monthStart(yearMonths[0]), to: monthEnd(yearMonths[yearMonths.length - 1]) };
    const series = yearMonths.map((m) => monthSummary(data, m));
    const tax = taxYearSummary(year, data.taxCategories, data.taxRecords, data.receipts);
    if (partial) generatedNotes.unshift(`${year} is still in progress — figures cover January to ${monthLabel(currentYM, true)} as of ${formatDate(app.today)}.`);
    generatedNotes.push(TAX_DISCLAIMER);
    return {
      filename: `drazren-finance-yearly-report-${year}`,
      title: `Yearly financial report — ${year}`,
      subtitle: `Prepared for ${app.user.name}`,
      meta: [
        ["Period", `${formatDate(range.from)} – ${formatDate(range.to)}`],
        ["Status", partial ? "Year in progress (partial)" : "Complete year"],
      ],
      notes: generatedNotes,
      sections: [
        summarySection(totalsOf(series), [
          ["Tax reliefs — total recorded", tax.totalSpent],
          ["Tax reliefs — counted after limits", tax.totalEligible],
        ]),
        monthRows(series),
        sliceSection("Spending by category", categoryBreakdown(data.expenses, range)),
        sliceSection("Income by category", incomeBreakdown(data.incomes, range)),
        ...recurringSections(data, yearMonths),
        taxSection(tax),
        transactionSection(data, range),
      ],
    };
  }

  async function runExport(format: ExportFormat) {
    setExporting(format);
    try {
      await exportDoc(buildDoc(), format);
      toast.success("Report exported", `${periodLabel} report downloaded as ${format === "xlsx" ? "Excel" : format.toUpperCase()}.`);
    } catch (err) {
      toast.error("Export failed", errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  const monthIndex = monthOptions.indexOf(ym);

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Monthly and yearly views of your income, spending, commitments, subscriptions and savings — ready to export."
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <Button size="sm" icon={<FileText className="size-4" />} loading={exporting === "pdf"} disabled={exporting !== null} onClick={() => runExport("pdf")}>
              PDF
            </Button>
            <Button size="sm" icon={<FileSpreadsheet className="size-4" />} loading={exporting === "xlsx"} disabled={exporting !== null} onClick={() => runExport("xlsx")}>
              Excel
            </Button>
            <Button size="sm" icon={<Sheet className="size-4" />} loading={exporting === "csv"} disabled={exporting !== null} onClick={() => runExport("csv")}>
              CSV
            </Button>
            <Button size="sm" variant="ghost" icon={<Printer className="size-4" />} onClick={() => window.print()}>
              Print
            </Button>
          </div>
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented
          className="no-print"
          label="Report type"
          value={mode}
          onChange={setMode}
          options={[
            { value: "monthly", label: "Monthly report" },
            { value: "yearly", label: "Yearly report" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {partial && (
            <Badge tone="gold" icon={<Info className="size-3" />}>
              {mode === "monthly" ? "Month in progress — partial figures" : "Year in progress — partial figures"}
            </Badge>
          )}
          {mode === "monthly" ? (
            <div className="no-print flex items-center gap-1">
              <IconButton label="Previous month" size="sm" disabled={monthIndex >= monthOptions.length - 1} onClick={() => setYm(monthOptions[monthIndex + 1])}>
                <ChevronLeft className="size-4" />
              </IconButton>
              <Select aria-label="Month" className="h-9 w-[168px]" value={ym} onChange={(e) => setYm(e.target.value)}>
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m, true)}
                  </option>
                ))}
              </Select>
              <IconButton label="Next month" size="sm" disabled={monthIndex <= 0} onClick={() => setYm(monthOptions[monthIndex - 1])}>
                <ChevronRight className="size-4" />
              </IconButton>
            </div>
          ) : (
            <Select aria-label="Year" className="no-print h-9 w-[120px]" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          )}
        </div>
      </div>

      <h2 className="mb-4 text-[17px] font-semibold tracking-tight text-ink">
        {mode === "monthly" ? `Monthly report — ${periodLabel}` : `Yearly report — ${periodLabel}`}
      </h2>

      {mode === "monthly" ? (
        <MonthlyReport key={ym} data={data} ym={ym} partial={partial} />
      ) : (
        <YearlyReport today={app.today} key={year} data={data} year={year} months={yearMonths} partial={partial} />
      )}
    </div>
  );
}
