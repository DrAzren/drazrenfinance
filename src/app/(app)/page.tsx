"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CalendarRange,
  Check,
  CheckCircle2,
  CreditCard,
  HeartPulse,
  Landmark,
  PiggyBank,
  Plus,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { request, useAction, useAppData, useSave, errorMessage } from "@/lib/client/api";
import { useForms } from "@/components/forms/forms-context";
import { TrendChart, type TrendSeries } from "@/components/charts/trend-chart";
import { DonutChart } from "@/components/charts/donut-chart";
import { AnimatedMoney, AnimatedNumber, FadeIn, ProgressBar, RingProgress } from "@/components/ui/motion";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Segmented, cn, type Tone } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/overlay";
import { addMonthsYM, diffMonthsYM, formatDate, monthLabel, monthShort, RANGE_PRESETS, relativeDays, resolveRange, previousRange, ymOf, type RangePreset } from "@/lib/finance/dates";
import { changePct, formatPct, formatRM } from "@/lib/finance/format";
import { explainHealth, healthScore } from "@/lib/finance/health";
import { unusualSpending } from "@/lib/finance/insights";
import { budgetStatuses, categoryBreakdown, monthSeries, overview, rangeSummary, topSlices, upcomingPayments, type UpcomingKind, type UpcomingPayment } from "@/lib/finance/summary";

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kuala_Lumpur" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Month-on-month change chip. `goodWhenUp` decides whether a rise is good news. */
function Delta({ current, previous, goodWhenUp, label = "vs last month" }: { current: number; previous: number; goodWhenUp: boolean; label?: string }) {
  const change = changePct(current, previous);
  if (change === null) return <span className="text-[11.5px] text-ink-3">No earlier figure to compare</span>;
  const up = change > 0;
  const flat = Math.abs(change) < 0.5;
  const good = flat ? null : up === goodWhenUp;
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-3">
      <span className={cn("inline-flex items-center gap-0.5 font-medium", good === null ? "text-ink-2" : good ? "text-good" : "text-warning")}>
        {flat ? null : up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
        {flat ? "No change" : `${Math.abs(change).toFixed(change >= 100 || change <= -100 ? 0 : 1)}%`}
      </span>
      {label}
    </span>
  );
}

function StatTile({
  icon,
  label,
  value,
  footer,
  accent = "emerald",
  delay = 0,
  href,
  estimate,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  footer?: ReactNode;
  accent?: "emerald" | "gold" | "neutral";
  delay?: number;
  href?: string;
  estimate?: boolean;
}) {
  const body = (
    <Card className={cn("group h-full transition-colors", href && "hover:border-line-strong")}>
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "flex size-9 items-center justify-center rounded-xl",
            accent === "gold" ? "bg-gold-soft text-gold" : accent === "neutral" ? "bg-glass-strong text-ink-2" : "bg-emerald-soft text-emerald-bright",
          )}
        >
          {icon}
        </span>
        {estimate && <Badge tone="gold">Estimate</Badge>}
      </div>
      <p className="mt-4 text-[12.5px] text-ink-2">{label}</p>
      <p className="mt-1 whitespace-nowrap text-[clamp(15px,10.5cqw,22px)] font-semibold leading-tight tracking-tight text-ink">{value}</p>
      {footer && <div className="mt-1.5">{footer}</div>}
    </Card>
  );
  return (
    <FadeIn delay={delay} className="@container h-full">
      {href ? (
        <Link href={href} className="block h-full">
          {body}
        </Link>
      ) : (
        body
      )}
    </FadeIn>
  );
}

/** Hero balance card with a soft parallax glow that follows the pointer. */
function BalanceCard({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);
  const sx = useSpring(mx, { stiffness: 120, damping: 20 });
  const sy = useSpring(my, { stiffness: 120, damping: 20 });
  const glowX = useTransform(sx, [0, 1], ["-12%", "12%"]);
  const glowY = useTransform(sy, [0, 1], ["-14%", "14%"]);
  const tiltX = useTransform(sy, [0, 1], [1.6, -1.6]);
  const tiltY = useTransform(sx, [0, 1], [-1.6, 1.6]);
  return (
    <motion.div
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        mx.set((e.clientX - r.left) / r.width);
        my.set((e.clientY - r.top) / r.height);
      }}
      onPointerLeave={() => {
        mx.set(0.5);
        my.set(0.5);
      }}
      style={reduce ? undefined : { rotateX: tiltX, rotateY: tiltY, transformPerspective: 1400 }}
      initial={reduce ? false : { opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      className="relative h-full overflow-hidden rounded-[24px] balance-card border border-emerald/25 p-6 shadow-[0_30px_80px_-40px_var(--emerald)] sm:p-7"
    >
      <motion.div
        aria-hidden
        style={{ x: glowX, y: glowY }}
        className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-emerald/25 blur-3xl"
      />
      <motion.div
        aria-hidden
        style={{ x: glowY, y: glowX }}
        className="pointer-events-none absolute -bottom-28 -left-10 size-64 rounded-full bg-gold/15 blur-3xl"
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" />
      <div className="relative">{children}</div>
    </motion.div>
  );
}

const kindMeta: Record<UpcomingKind, { label: string; icon: ReactNode; tone: Tone }> = {
  loan: { label: "Loan", icon: <Landmark className="size-4" />, tone: "info" },
  credit_card: { label: "Credit card", icon: <CreditCard className="size-4" />, tone: "info" },
  insurance: { label: "Insurance", icon: <ShieldCheck className="size-4" />, tone: "gold" },
  annual: { label: "Annual", icon: <CalendarRange className="size-4" />, tone: "gold" },
  commitment: { label: "Commitment", icon: <CalendarClock className="size-4" />, tone: "neutral" },
  subscription: { label: "Subscription", icon: <Repeat className="size-4" />, tone: "emerald" },
};

type UpcomingFilter = "all" | "bills" | "loans" | "insurance" | "subscriptions";

function matchesFilter(p: UpcomingPayment, f: UpcomingFilter): boolean {
  if (f === "all") return true;
  if (f === "subscriptions") return p.kind === "subscription";
  if (f === "loans") return p.kind === "loan" || p.kind === "credit_card";
  if (f === "insurance") return p.kind === "insurance";
  return p.kind === "commitment" || p.kind === "annual";
}

type ChartView = "income_expenses" | "cash_flow" | "spending" | "savings";

const CHART_VIEWS: { value: ChartView; label: string }[] = [
  { value: "income_expenses", label: "Income vs expenses" },
  { value: "cash_flow", label: "Net cash flow" },
  { value: "spending", label: "Spending" },
  { value: "savings", label: "Savings rate" },
];

export default function DashboardPage() {
  const app = useAppData().data!;
  const { data, today } = app;
  const { openForm } = useForms();
  const toast = useToast();
  const ym = ymOf(today);

  const [preset, setPreset] = useState<RangePreset>("last_6_months");
  const [custom, setCustom] = useState({ from: `${ym.slice(0, 4)}-01-01`, to: today });
  const [view, setView] = useState<ChartView>("income_expenses");
  const [upcomingFilter, setUpcomingFilter] = useState<UpcomingFilter>("all");

  const o = useMemo(() => overview(data, ym, today), [data, ym, today]);
  const health = useMemo(() => healthScore(data, ym, today), [data, ym, today]);
  const healthWhy = useMemo(() => explainHealth(health, healthScore(data, addMonthsYM(ym, -1))), [data, ym, health]);
  /** Income the month's ratios are measured against: typical income until this month's has mostly arrived. */
  const incomeBasis = o.incomePending ? o.typicalIncome : o.month.income;
  const savingsRate = o.incomePending ? o.typicalSavingsRate : o.month.savingsRate;
  const upcoming = useMemo(() => upcomingPayments(data, today, 45), [data, today]);
  const unusual = useMemo(() => unusualSpending(data.expenses, ym), [data.expenses, ym]);
  const budgets = useMemo(() => budgetStatuses(data, ym).filter((b) => b.level !== "ok"), [data, ym]);

  const range = useMemo(() => resolveRange(preset, today, custom), [preset, today, custom]);
  const summary = useMemo(() => rangeSummary(data, range), [data, range]);
  const prev = useMemo(() => rangeSummary(data, previousRange(range)), [data, range]);
  const slices = useMemo(() => topSlices(categoryBreakdown(data.expenses, range), 6), [data.expenses, range]);

  // Short ranges are shown alongside earlier months so there is always something to compare with.
  const chartMonths = useMemo(() => {
    const fromYM = ymOf(range.from);
    const toYM = ymOf(range.to);
    if (diffMonthsYM(fromYM, toYM) + 1 >= 3) return summary.months;
    return monthSeries(data, addMonthsYM(toYM, -5), toYM);
  }, [data, range, summary.months]);
  const padded = chartMonths !== summary.months;
  const chartData = chartMonths.map((m) => ({
    label: chartMonths.length > 12 || chartMonths[0].ym.slice(0, 4) !== chartMonths[chartMonths.length - 1].ym.slice(0, 4) ? monthLabel(m.ym) : monthShort(m.ym),
    income: m.income,
    outflow: m.outflow,
    net: m.net,
    expenses: m.expenses,
    commitments: m.commitments,
    subscriptions: m.subscriptions,
    savingsRate: m.savingsRate === null ? null : Math.round(m.savingsRate * 10) / 10,
  }));
  const chartSeries: Record<ChartView, TrendSeries[]> = {
    income_expenses: [
      { key: "income", label: "Income", color: "var(--series-1)", type: "bar" },
      { key: "outflow", label: "Total outgoings", color: "var(--series-2)", type: "bar" },
    ],
    cash_flow: [{ key: "net", label: "Net cash flow", color: "var(--series-1)", type: "bar" }],
    spending: [
      { key: "expenses", label: "Recorded expenses", color: "var(--series-2)", type: "bar", stackId: "out" },
      { key: "commitments", label: "Commitments", color: "var(--series-3)", type: "bar", stackId: "out" },
      { key: "subscriptions", label: "Subscriptions", color: "var(--series-5)", type: "bar", stackId: "out" },
    ],
    savings: [{ key: "savingsRate", label: "Savings rate", color: "var(--series-1)", type: "area" }],
  };

  const markPaid = useSave("payments");
  const demo = useAction(() => request("/api/demo", { method: "POST" }));

  const isEmpty = !data.incomes.length && !data.expenses.length && !data.commitments.length && !data.subscriptions.length;
  const firstName = app.user.name.trim().split(/\s+/).slice(0, 2).join(" ");
  const shownUpcoming = upcoming.filter((p) => matchesFilter(p, upcomingFilter));
  const upcomingTotal = shownUpcoming.reduce((t, p) => t + p.amount, 0);
  const scoreColor =
    health.score === null ? "var(--text-3)" : health.score >= 65 ? "var(--emerald)" : health.score >= 45 ? "var(--warning)" : "var(--critical)";

  return (
    <div className="flex flex-col gap-6">
      <FadeIn>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[13px] text-ink-3">{formatDate(today, { weekday: true, year: true })}</p>
            <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-tight text-ink sm:text-[30px]">
              {greeting()}, <span className="text-gradient-gold">{firstName}</span>
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "income" })}>
              Income
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "expense" })}>
              Expense
            </Button>
          </div>
        </div>
      </FadeIn>

      {isEmpty && (
        <FadeIn delay={0.05}>
          <Card>
            <EmptyState
              icon={<Sparkles className="size-6" />}
              title="Welcome to your financial command centre"
              description="Start by recording your income, expenses, commitments and subscriptions — or load a realistic sample profile to explore every feature first. Demo data is clearly marked and can be removed in one click."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "income" })}>
                    Add my first income
                  </Button>
                  <Button
                    variant="gold"
                    loading={demo.isPending}
                    onClick={() =>
                      demo.mutate(undefined, {
                        onSuccess: () => toast.success("Demo data loaded", "Everything you see is sample data until you remove it."),
                        onError: (err) => toast.error("Could not load demo data", errorMessage(err)),
                      })
                    }
                  >
                    Explore with demo data
                  </Button>
                </div>
              }
            />
          </Card>
        </FadeIn>
      )}

      {/* ── Financial summary ─────────────────────────────────────────────── */}
      <section aria-label="Financial summary" className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <BalanceCard>
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
                <Wallet className="size-4 text-gold" /> Available balance · {monthLabel(ym, true)}
              </p>
              {o.incomePending ? (
                <Badge tone="gold">Month in progress</Badge>
              ) : (
                <Badge tone={o.availableBalance >= 0 ? "emerald" : "critical"}>{o.availableBalance >= 0 ? "Surplus" : "Shortfall"}</Badge>
              )}
            </div>
            <p className="mt-4 text-[40px] font-semibold leading-none tracking-tight text-ink sm:text-[46px]">
              <AnimatedMoney value={o.availableBalance} />
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">
              {o.incomePending
                ? `Income recorded so far, less expenses and the full month of commitments and subscriptions. A typical month brings in ${formatRM(o.typicalIncome, { decimals: false })} (${o.typicalIncomeMonths}-month average), so this will change as income arrives.`
                : "Income recorded this month, less expenses, commitments and subscriptions."}
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-line bg-glass p-3.5">
                <p className="flex items-center gap-1.5 text-[12px] text-ink-2">
                  <TrendingUp className="size-3.5 text-emerald-bright" /> Money in
                </p>
                <p className="mt-1 text-[17px] font-semibold text-ink">
                  <AnimatedMoney value={o.month.income} decimals={false} />
                </p>
              </div>
              <div className="rounded-2xl border border-line bg-glass p-3.5">
                <p className="flex items-center gap-1.5 text-[12px] text-ink-2">
                  <TrendingDown className="size-3.5 text-gold" /> Money out
                </p>
                <p className="mt-1 text-[17px] font-semibold text-ink">
                  <AnimatedMoney value={o.month.outflow} decimals={false} />
                </p>
              </div>
            </div>
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-[12px] text-ink-2">
                <span>{o.incomePending ? "Share of typical income used" : "Share of income used"}</span>
                <span className="tnum font-medium text-ink">{incomeBasis > 0 ? formatPct((o.month.outflow / incomeBasis) * 100) : "—"}</span>
              </div>
              <ProgressBar
                value={incomeBasis > 0 ? (o.month.outflow / incomeBasis) * 100 : 0}
                tone={o.month.outflow > incomeBasis ? "critical" : o.month.outflow > incomeBasis * 0.9 ? "warning" : "emerald"}
                label={o.incomePending ? "Share of typical monthly income used so far" : "Share of income used this month"}
              />
            </div>
          </BalanceCard>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:col-span-7 lg:grid-cols-4">
          <StatTile
            delay={0.05}
            icon={<TrendingUp className="size-[18px]" />}
            label="Monthly income"
            value={<AnimatedMoney value={o.month.income} decimals={false} />}
            footer={
              o.incomePending ? (
                <span className="text-[11.5px] text-ink-3">So far · typically {formatRM(o.typicalIncome, { decimals: false })}</span>
              ) : (
                <Delta current={o.month.income} previous={o.previous.income} goodWhenUp />
              )
            }
            href="/transactions?type=income"
          />
          <StatTile
            delay={0.08}
            accent="gold"
            icon={<TrendingDown className="size-[18px]" />}
            label="Monthly expenses"
            value={<AnimatedMoney value={o.month.expenses} decimals={false} />}
            footer={<Delta current={o.month.expenses} previous={o.previous.expenses} goodWhenUp={false} />}
            href="/transactions?type=expense"
          />
          <StatTile
            delay={0.11}
            accent="neutral"
            icon={<CalendarClock className="size-[18px]" />}
            label="Monthly commitments"
            value={<AnimatedMoney value={o.month.commitments} decimals={false} />}
            footer={<span className="text-[11.5px] text-ink-3">{o.committedShare === null ? "Monthly-equivalent basis" : `${formatPct(o.committedShare)} of ${o.incomePending ? "typical " : ""}income with subscriptions`}</span>}
            href="/commitments"
          />
          <StatTile
            delay={0.14}
            accent="neutral"
            icon={<Repeat className="size-[18px]" />}
            label="Subscriptions"
            value={<AnimatedMoney value={o.month.subscriptions} decimals={false} />}
            footer={<span className="text-[11.5px] text-ink-3">{o.subscriptions.activeCount} active · {formatRM(o.subscriptions.annual, { decimals: false })} a year</span>}
            href="/subscriptions"
          />
          <StatTile
            delay={0.17}
            accent="gold"
            icon={<PiggyBank className="size-[18px]" />}
            label="Total savings"
            value={<AnimatedMoney value={o.totalSavings} decimals={false} />}
            footer={<span className="text-[11.5px] text-ink-3">Goals + other savings</span>}
            href="/goals"
          />
          <StatTile
            delay={0.2}
            icon={<Sparkles className="size-[18px]" />}
            label="Savings rate"
            value={savingsRate === null ? "—" : <AnimatedNumber value={savingsRate} format={(n) => `${n.toFixed(1)}%`} />}
            footer={
              o.incomePending ? (
                <span className="text-[11.5px] text-ink-3">{o.typicalIncomeMonths}-month average · this month is still in progress</span>
              ) : o.month.savingsRate === null ? (
                <span className="text-[11.5px] text-ink-3">Needs income this month</span>
              ) : o.previous.savingsRate === null ? (
                <span className="text-[11.5px] text-ink-3">Of this month&apos;s income</span>
              ) : (
                <span className="text-[11.5px] text-ink-3">
                  {o.month.savingsRate >= o.previous.savingsRate ? "Up" : "Down"} from {o.previous.savingsRate.toFixed(1)}% last month
                </span>
              )
            }
          />
          <StatTile
            delay={0.23}
            accent="neutral"
            icon={<CalendarRange className="size-[18px]" />}
            label="Annual commitments"
            value={<AnimatedMoney value={o.commitments.annualTotal} decimals={false} />}
            footer={<span className="text-[11.5px] text-ink-3">{formatRM(o.commitments.monthlyEquivalent, { decimals: false })} a month to reserve</span>}
            href="/commitments"
          />
          <StatTile
            delay={0.26}
            accent="gold"
            estimate
            icon={<Landmark className="size-[18px]" />}
            label="Estimated yearly expenses"
            value={<AnimatedMoney value={o.estimatedYearlyExpenses} decimals={false} />}
            footer={
              <span className="text-[11.5px] text-ink-3">
                {o.estimateBasisMonths ? `From ${o.estimateBasisMonths} month${o.estimateBasisMonths === 1 ? "" : "s"} of spending` : "Commitments and subscriptions only"}
              </span>
            }
            href="/reports"
          />
        </div>
      </section>

      {/* ── Cash flow + health ────────────────────────────────────────────── */}
      <section className="grid gap-4 xl:grid-cols-12">
        <FadeIn delay={0.1} className="xl:col-span-8">
          <Card className="h-full">
            <CardHeader
              title="Cash flow overview"
              subtitle={`${formatDate(range.from, { year: true })} – ${formatDate(range.to, { year: true })}`}
              action={
                <select
                  aria-label="Period"
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as RangePreset)}
                  className="h-9 rounded-xl border border-line bg-glass px-3 text-[13px] text-ink focus:border-emerald focus:outline-none sm:hidden"
                >
                  {RANGE_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              }
            />
            <div className="mb-4 hidden sm:block">
              <Segmented value={preset} onChange={setPreset} options={RANGE_PRESETS} size="sm" label="Period" />
            </div>
            {preset === "custom" && (
              <div className="mb-4 grid max-w-md grid-cols-2 gap-3">
                <Field label="From" htmlFor="range-from">
                  <Input id="range-from" type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} />
                </Field>
                <Field label="To" htmlFor="range-to">
                  <Input id="range-to" type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} />
                </Field>
              </div>
            )}

            <div className="mb-5 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
              {[
                { label: "Income", value: summary.income, prev: prev.income, goodWhenUp: true },
                { label: "Total outgoings", value: summary.outflow, prev: prev.outflow, goodWhenUp: false },
                { label: "Net cash flow", value: summary.net, prev: prev.net, goodWhenUp: true },
              ].map((s) => (
                <div key={s.label}>
                  <p className="text-[12px] text-ink-3">{s.label}</p>
                  <p className="mt-0.5 text-[18px] font-semibold tracking-tight text-ink">{formatRM(s.value, { decimals: false })}</p>
                  <Delta current={s.value} previous={s.prev} goodWhenUp={s.goodWhenUp} label="vs previous period" />
                </div>
              ))}
              <div>
                <p className="text-[12px] text-ink-3">Savings rate</p>
                <p className="mt-0.5 text-[18px] font-semibold tracking-tight text-ink">{formatPct(summary.savingsRate, 1)}</p>
                <span className="text-[11.5px] text-ink-3">{prev.savingsRate === null ? "No earlier figure to compare" : `${prev.savingsRate.toFixed(1)}% previous period`}</span>
              </div>
            </div>

            <div className="mb-3">
              <Segmented value={view} onChange={setView} options={CHART_VIEWS} size="sm" label="Chart view" />
            </div>
            <TrendChart
              data={chartData}
              series={chartSeries[view]}
              format={view === "savings" ? "percent" : "money"}
              zeroLine={view === "cash_flow" || view === "savings"}
              height={290}
              emptyLabel="Record income or expenses to see your cash flow"
            />
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-3">
              {padded && "Earlier months are included in the chart for comparison. "}
              Commitments and subscriptions are counted at their monthly equivalent; the current month is still in progress.
            </p>
          </Card>
        </FadeIn>

        <FadeIn delay={0.15} className="xl:col-span-4">
          <Card className="h-full">
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <HeartPulse className="size-4 text-emerald-bright" /> Financial health score
                </span>
              }
              subtitle="Seven factors, calculated from your records"
            />
            <div className="flex flex-col items-center">
              <RingProgress value={health.score ?? 0} size={172} stroke={13} color={scoreColor} label={health.score === null ? "No score yet" : `Financial health score ${health.score} out of 100`}>
                {health.score === null ? (
                  <span className="px-6 text-[12.5px] leading-snug text-ink-2">Not enough data yet</span>
                ) : (
                  <>
                    <span className="text-[44px] font-semibold leading-none tracking-tight text-ink">
                      <AnimatedNumber value={health.score} />
                    </span>
                    <span className="mt-1 text-[11.5px] text-ink-3">out of 100</span>
                  </>
                )}
              </RingProgress>
              {health.score !== null && (
                <div className="mt-3 flex items-center gap-2">
                  <Badge tone={health.score >= 65 ? "good" : health.score >= 45 ? "warning" : "critical"}>{health.bandLabel}</Badge>
                  {healthWhy.delta !== null && Math.abs(healthWhy.delta) >= 1 && (
                    <span className={cn("inline-flex items-center gap-0.5 text-[12px] font-medium", healthWhy.delta > 0 ? "text-good" : "text-warning")}>
                      {healthWhy.delta > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                      {Math.abs(healthWhy.delta)} pts
                    </span>
                  )}
                </div>
              )}
              <p className="mt-3 text-center text-[13px] leading-relaxed text-ink-2">{healthWhy.headline}</p>
            </div>

            <ul className="mt-5 flex flex-col gap-3">
              {health.factors.map((f) => (
                <li key={f.key}>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="text-[12.5px] text-ink">{f.label}</span>
                    <span className="tnum text-[12px] text-ink-3">{f.score === null ? "No data" : `${Math.round(f.score)}/100`}</span>
                  </div>
                  <ProgressBar
                    value={f.score ?? 0}
                    height={5}
                    tone={f.score === null ? "neutral" : f.score >= 75 ? "emerald" : f.score >= 50 ? "gold" : f.score >= 30 ? "warning" : "critical"}
                    label={f.label}
                  />
                  <p className="mt-1 text-[11.5px] leading-snug text-ink-3" title={f.benchmark}>
                    {f.value}
                  </p>
                </li>
              ))}
            </ul>
            <Link
              href={`/advisor?q=${encodeURIComponent("Explain my financial health score and the three most effective things I can do to improve it.")}`}
              className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-bright hover:underline"
            >
              <Sparkles className="size-3.5" /> Ask the AI Advisor to explain <ArrowRight className="size-3.5" />
            </Link>
          </Card>
        </FadeIn>
      </section>

      {/* ── Upcoming payments + spending ──────────────────────────────────── */}
      <section className="grid gap-4 xl:grid-cols-12">
        <FadeIn delay={0.1} className="xl:col-span-7">
          <Card className="h-full">
            <CardHeader
              title="Upcoming payments"
              subtitle={shownUpcoming.length ? `${shownUpcoming.length} due in the next 45 days · ${formatRM(upcomingTotal, { decimals: false })}` : "Next 45 days"}
              action={
                <Link href="/commitments" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-emerald-bright hover:underline">
                  Manage <ArrowRight className="size-3.5" />
                </Link>
              }
            />
            <div className="mb-3">
              <Segmented
                size="sm"
                label="Payment type"
                value={upcomingFilter}
                onChange={setUpcomingFilter}
                options={[
                  { value: "all", label: "All" },
                  { value: "bills", label: "Commitments" },
                  { value: "loans", label: "Loans & cards" },
                  { value: "insurance", label: "Insurance" },
                  { value: "subscriptions", label: "Renewals" },
                ]}
              />
            </div>
            {shownUpcoming.length === 0 ? (
              <EmptyState
                className="py-8"
                icon={<CheckCircle2 className="size-6" />}
                title="Nothing due"
                description={upcoming.length ? "No payments of this type in the next 45 days." : "Add your commitments and subscriptions to see due dates and reminders here."}
                action={
                  !upcoming.length && (
                    <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "commitment" })}>
                      Add commitment
                    </Button>
                  )
                }
              />
            ) : (
              <ul className="scroll-thin -mx-2 flex max-h-[420px] flex-col overflow-y-auto">
                {shownUpcoming.map((p) => {
                  const meta = kindMeta[p.kind];
                  const overdue = p.status === "overdue";
                  const soon = !overdue && p.daysUntil <= 3;
                  return (
                    <li key={`${p.source}-${p.id}-${p.due}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass">
                      <span
                        className={cn(
                          "flex size-10 shrink-0 flex-col items-center justify-center rounded-xl border text-center leading-none",
                          overdue ? "border-critical/30 bg-critical-soft" : soon ? "border-warning/30 bg-warning-soft" : "border-line bg-glass-strong",
                        )}
                      >
                        <span className="text-[9.5px] uppercase tracking-wide text-ink-3">{monthShort(ymOf(p.due))}</span>
                        <span className="tnum text-[14px] font-semibold text-ink">{Number(p.due.slice(8, 10))}</span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium text-ink">{p.name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge tone={meta.tone} icon={<span className="[&>svg]:size-3">{meta.icon}</span>}>
                            {meta.label}
                          </Badge>
                          <span className={cn("inline-flex items-center gap-1 text-[12px]", overdue ? "font-medium text-critical" : soon ? "font-medium text-warning" : "text-ink-3")}>
                            {overdue && <AlertTriangle className="size-3" />}
                            {overdue ? `Overdue · ${relativeDays(p.due, today)}` : relativeDays(p.due, today)}
                          </span>
                        </div>
                      </div>
                      <span className="tnum shrink-0 text-[13.5px] font-semibold text-ink">{formatRM(p.amount)}</span>
                      {p.source === "commitment" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="shrink-0"
                          icon={<Check className="size-3.5" />}
                          loading={markPaid.isPending && markPaid.variables?.values.refId === p.id}
                          onClick={() =>
                            markPaid.mutate(
                              { values: { kind: "commitment", refId: p.id, dueDate: p.due, amount: p.amount } },
                              {
                                onSuccess: () => toast.success(`${p.name} marked as paid`),
                                onError: (err) => toast.error("Could not mark as paid", errorMessage(err)),
                              },
                            )
                          }
                        >
                          <span className="hidden sm:inline">Mark paid</span>
                        </Button>
                      ) : (
                        <span className="hidden w-[68px] shrink-0 sm:block" />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </FadeIn>

        <FadeIn delay={0.15} className="xl:col-span-5">
          <Card className="h-full">
            <CardHeader
              title="Where your money goes"
              subtitle={`Recorded expenses · ${RANGE_PRESETS.find((p) => p.value === preset)?.label.toLowerCase()}`}
              action={
                <Link href="/transactions?type=expense" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-emerald-bright hover:underline">
                  Details <ArrowRight className="size-3.5" />
                </Link>
              }
            />
            <DonutChart
              slices={slices.map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} transaction${s.count === 1 ? "" : "s"}` }))}
              totalLabel="Total spent"
              size={188}
              className="sm:flex-col xl:flex-col 2xl:flex-row"
              empty="No expenses recorded in this period"
            />
          </Card>
        </FadeIn>
      </section>

      {/* ── Things to look at ─────────────────────────────────────────────── */}
      {(budgets.length > 0 || unusual.length > 0) && (
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader title="Worth a look" subtitle="Budget alerts and unusual spending this month" />
            <div className="grid gap-3 md:grid-cols-2">
              {budgets.slice(0, 4).map((b) => (
                <Link key={b.budget.id} href="/budgets" className="rounded-2xl border border-line bg-glass p-4 transition-colors hover:border-line-strong">
                  <div className="flex items-center justify-between gap-3">
                    <p className="truncate text-[13.5px] font-medium text-ink">{b.budget.category} budget</p>
                    <Badge tone={b.level === "over" ? "critical" : "warning"} icon={<AlertTriangle className="size-3" />}>
                      {b.level === "over" ? "Exceeded" : b.level === "warn90" ? "90% used" : "75% used"}
                    </Badge>
                  </div>
                  <ProgressBar className="mt-3" value={b.used} tone={b.level === "over" ? "critical" : "warning"} height={6} label={`${b.budget.category} budget used`} />
                  <p className="mt-2 text-[12px] text-ink-2">
                    {formatRM(b.spent)} of {formatRM(b.budget.amount)} ·{" "}
                    {b.remaining >= 0 ? `${formatRM(b.remaining)} left` : `${formatRM(Math.abs(b.remaining))} over`}
                  </p>
                </Link>
              ))}
              {unusual.slice(0, 4).map((u, i) => (
                <Link key={`${u.kind}-${u.category}-${i}`} href={`/transactions?type=expense&category=${encodeURIComponent(u.category)}`} className="rounded-2xl border border-line bg-glass p-4 transition-colors hover:border-line-strong">
                  <div className="flex items-center justify-between gap-3">
                    <p className="truncate text-[13.5px] font-medium text-ink">{u.title}</p>
                    <Badge tone="info" icon={<Sparkles className="size-3" />}>
                      Unusual
                    </Badge>
                  </div>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">{u.detail}</p>
                </Link>
              ))}
            </div>
          </Card>
        </FadeIn>
      )}
    </div>
  );
}
