"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Baby,
  BadgeCheck,
  Bell,
  BellOff,
  CalendarClock,
  Car,
  CheckCircle2,
  Clock,
  Cloud,
  CreditCard,
  Droplets,
  Dumbbell,
  GraduationCap,
  HandCoins,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Paperclip,
  Pencil,
  Plus,
  Repeat,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Undo2,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Commitment, Payment } from "@/db/schema";
import { errorMessage, useAppData, useRemove, useSave } from "@/lib/client/api";
import { FREQUENCIES } from "@/lib/constants";
import { addMonthsYM, diffMonthsYM, formatDate, monthEnd, monthLabel, monthShort, monthStart, monthsBetween, relativeDays, ymOf } from "@/lib/finance/dates";
import { formatRM, formatRMCompact, pct, round2 } from "@/lib/finance/format";
import {
  annualCost,
  commitmentDue,
  commitmentOccurrences,
  frequencyLabel,
  isAutoPaid,
  monthlyEquivalent,
  type DueInfo,
} from "@/lib/finance/recurrence";
import { commitmentTotals, monthSummary, topSlices, trailingAverages, type CategorySlice } from "@/lib/finance/summary";
import { DonutChart } from "@/components/charts/donut-chart";
import { useForms } from "@/components/forms/forms-context";
import { AnimatedMoney, AnimatedNumber, FadeIn, ProgressBar } from "@/components/ui/motion";
import { useConfirm, useToast } from "@/components/ui/overlay";
import { Badge, Button, Card, CardHeader, EmptyState, IconButton, Input, PageHeader, Segmented, Select, cn, type Tone } from "@/components/ui/primitives";

// ── Local helpers ───────────────────────────────────────────────────────────

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "House Installment": Home,
  "Car Installment": Car,
  "Personal Loan": Landmark,
  "Credit Card": CreditCard,
  Insurance: ShieldCheck,
  "Medical Card": HeartPulse,
  Internet: Wifi,
  "Mobile Phone": Smartphone,
  Electricity: Zap,
  Water: Droplets,
  "School Fees": GraduationCap,
  Childcare: Baby,
  "Software Subscriptions": Laptop,
  "Cloud Storage": Cloud,
  "Gym Membership": Dumbbell,
  "Professional Memberships": BadgeCheck,
  "Road Tax & Car Insurance": Car,
  "Zakat & Donations": HandCoins,
};

function perLabel(c: Pick<Commitment, "frequency" | "customMonths">): string {
  switch (c.frequency) {
    case "monthly":
      return "actual monthly payment";
    case "quarterly":
      return "per quarter";
    case "semiannual":
      return "every 6 months";
    case "annual":
      return "per year";
    case "once":
      return "one-time";
    default:
      return `every ${c.customMonths ?? 1} month${(c.customMonths ?? 1) === 1 ? "" : "s"}`;
  }
}

type RowStatus = "overdue" | "due_today" | "unpaid" | "paid" | "inactive" | "ended";

type Row = {
  c: Commitment;
  info: DueInfo;
  status: RowStatus;
  auto: boolean;
  /** The payment record settling the most recently paid occurrence, when one exists (auto-debit has none) */
  lastPayment: Payment | null;
  monthly: number;
  yearly: number;
  receipts: number;
};

function rowStatus(c: Commitment, info: DueInfo): RowStatus {
  if (c.frequency !== "once" && !c.active) return "inactive";
  switch (info.status) {
    case "overdue":
      return "overdue";
    case "due_today":
      return "due_today";
    case "paid":
      return "paid";
    case "ended":
      return "ended";
    default:
      return "unpaid";
  }
}

const STATUS_META: Record<RowStatus, { label: string; tone: Tone; icon: LucideIcon }> = {
  overdue: { label: "Overdue", tone: "critical", icon: AlertTriangle },
  due_today: { label: "Due today", tone: "warning", icon: Clock },
  unpaid: { label: "Unpaid", tone: "neutral", icon: Clock },
  paid: { label: "Paid", tone: "good", icon: CheckCircle2 },
  inactive: { label: "Inactive", tone: "neutral", icon: BellOff },
  ended: { label: "Completed", tone: "neutral", icon: CheckCircle2 },
};

function StatusBadge({ status, auto }: { status: RowStatus; auto?: boolean }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  const label = auto && status === "paid" ? "Paid · auto debit" : auto && status === "unpaid" ? "Auto debit scheduled" : meta.label;
  return (
    <Badge tone={auto && status === "unpaid" ? "info" : meta.tone} icon={<Icon className="size-3" />}>
      {label}
    </Badge>
  );
}

function Stat({ label, value, hint, icon, delay = 0, children }: { label: string; value: ReactNode; hint?: ReactNode; icon: ReactNode; delay?: number; children?: ReactNode }) {
  return (
    <FadeIn delay={delay} className="h-full">
      <Card className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12.5px] font-medium text-ink-2">{label}</p>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-soft text-emerald-bright">{icon}</span>
        </div>
        <p className="mt-3 text-[26px] font-semibold leading-none tracking-tight text-ink">{value}</p>
        {hint && <p className="mt-2 text-[12px] leading-snug text-ink-3">{hint}</p>}
        {children}
      </Card>
    </FadeIn>
  );
}

function MiniStat({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] text-ink-3">{label}</p>
      <p className={cn("tnum mt-0.5 truncate text-[13px]", strong ? "font-semibold text-gold" : "font-medium text-ink")}>{value}</p>
    </div>
  );
}

type Occurrence = { key: string; c: Commitment; date: string; status: "paid" | "overdue" | "due_today" | "upcoming" | "passed"; periodic: boolean; auto: boolean };

const OCC_META: Record<Occurrence["status"], { label: string; tone: Tone; icon: LucideIcon; dot: string }> = {
  paid: { label: "Paid", tone: "good", icon: CheckCircle2, dot: "bg-good" },
  overdue: { label: "Overdue", tone: "critical", icon: AlertTriangle, dot: "bg-critical" },
  due_today: { label: "Due today", tone: "warning", icon: Clock, dot: "bg-warning" },
  upcoming: { label: "Upcoming", tone: "neutral", icon: Clock, dot: "bg-ink-3" },
  passed: { label: "Passed", tone: "neutral", icon: Clock, dot: "bg-ink-3" },
};

type StatusFilter = "all" | "unpaid" | "paid" | "overdue" | "inactive";

// ── Page ────────────────────────────────────────────────────────────────────

export default function CommitmentsPage() {
  const app = useAppData().data!;
  const { data, today } = app;
  const { openForm } = useForms();
  const toast = useToast();
  const confirm = useConfirm();
  const savePayment = useSave<Payment>("payments");
  const removePayment = useRemove("payments");
  const removeCommitment = useRemove("commitments");
  const [busy, setBusy] = useState<string | null>(null);

  const ym = ymOf(today);
  const [selectedMonth, setSelectedMonth] = useState(ym);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [frequency, setFrequency] = useState("all");
  const [status, setStatus] = useState<StatusFilter>("all");

  const rows = useMemo<Row[]>(() => {
    return data.commitments
      .map((c) => {
        const info = commitmentDue(c, data.payments, today);
        const lastPayment = info.lastPaid
          ? (data.payments.find((p) => p.kind === "commitment" && p.refId === c.id && p.dueDate === info.lastPaid) ?? null)
          : null;
        return {
          c,
          info,
          status: rowStatus(c, info),
          auto: isAutoPaid(c),
          lastPayment,
          monthly: monthlyEquivalent(c.amount, c.frequency, c.customMonths),
          yearly: annualCost(c.amount, c.frequency, c.customMonths),
          receipts: data.receipts.filter((r) => r.linkedType === "commitment" && r.linkedId === c.id).length,
        };
      })
      .sort((a, b) => {
        const rank = (r: Row) => (r.status === "inactive" || r.status === "ended" ? 1 : 0);
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if (a.info.due && b.info.due) return a.info.due.localeCompare(b.info.due) || b.c.amount - a.c.amount;
        if (a.info.due) return -1;
        if (b.info.due) return 1;
        return a.c.name.localeCompare(b.c.name);
      });
  }, [data.commitments, data.payments, data.receipts, today]);

  const totals = useMemo(() => commitmentTotals(data.commitments), [data.commitments]);
  const income = useMemo(() => {
    const current = monthSummary(data, ym).income;
    if (current > 0) return { amount: current, basis: `of ${monthLabel(ym, true)} income recorded so far` };
    const avg = trailingAverages(data, addMonthsYM(ym, -1), 3);
    if (avg.income > 0) return { amount: avg.income, basis: `of your average monthly income (last ${avg.months} month${avg.months === 1 ? "" : "s"} with data)` };
    return { amount: 0, basis: "" };
  }, [data, ym]);
  const committedShare = income.amount > 0 ? pct(totals.monthlyEquivalent, income.amount) : null;

  const counts = useMemo(() => {
    const live = rows.filter((r) => r.status !== "inactive" && r.status !== "ended");
    return {
      paid: live.filter((r) => r.status === "paid").length,
      unpaid: live.filter((r) => r.status === "unpaid" || r.status === "due_today").length,
      overdue: live.filter((r) => r.status === "overdue").length,
      overdueAmount: round2(live.filter((r) => r.status === "overdue").reduce((t, r) => t + r.c.amount, 0)),
    };
  }, [rows]);

  // Twelve-month timeline: every occurrence of every running commitment, grouped by month.
  const timeline = useMemo(() => {
    const months = monthsBetween(ym, addMonthsYM(ym, 11));
    const paidKeys = new Set(data.payments.filter((p) => p.kind === "commitment").map((p) => `${p.refId}|${p.dueDate}`));
    return months.map((m) => {
      const items: Occurrence[] = [];
      for (const r of rows) {
        const { c } = r;
        if (!c.active) continue;
        for (const date of commitmentOccurrences(c, monthStart(m), monthEnd(m))) {
          let st: Occurrence["status"];
          if (paidKeys.has(`${c.id}|${date}`) || (r.auto && date < today)) st = "paid";
          else if (date === r.info.due && (r.info.status === "overdue" || r.info.status === "due_today")) st = r.info.status;
          else if (date < today) st = "passed";
          else st = "upcoming";
          items.push({ key: `${c.id}|${date}`, c, date, status: st, periodic: c.frequency !== "monthly", auto: r.auto });
        }
      }
      items.sort((a, b) => a.date.localeCompare(b.date) || b.c.amount - a.c.amount);
      const regular = round2(items.filter((i) => !i.periodic).reduce((t, i) => t + i.c.amount, 0));
      const periodic = round2(items.filter((i) => i.periodic).reduce((t, i) => t + i.c.amount, 0));
      return { ym: m, items, regular, periodic, total: round2(regular + periodic) };
    });
  }, [rows, data.payments, ym, today]);
  const timelineMax = Math.max(1, ...timeline.map((m) => m.total));
  const activeMonth = timeline.find((m) => m.ym === selectedMonth) ?? timeline[0];

  const attention = useMemo(
    () =>
      rows
        .filter((r) => r.info.due && r.info.daysUntil !== null && r.info.daysUntil <= 30 && (r.status === "overdue" || r.status === "due_today" || r.status === "unpaid"))
        .sort((a, b) => (a.info.due ?? "").localeCompare(b.info.due ?? "")),
    [rows],
  );

  const donut = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    let total = 0;
    for (const r of rows) {
      if (!r.c.active || r.c.frequency === "once") continue;
      const cur = map.get(r.c.category) ?? { amount: 0, count: 0 };
      cur.amount += r.monthly;
      cur.count += 1;
      map.set(r.c.category, cur);
      total += r.monthly;
    }
    const slices: CategorySlice[] = [...map.entries()]
      .map(([cat, v]) => ({ category: cat, amount: round2(v.amount), count: v.count, share: pct(v.amount, total) }))
      .sort((a, b) => b.amount - a.amount);
    return topSlices(slices, 6).map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} commitment${s.count === 1 ? "" : "s"}` }));
  }, [rows]);

  const categories = useMemo(() => [...new Set(data.commitments.map((c) => c.category))].sort(), [data.commitments]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !`${r.c.name} ${r.c.category} ${r.c.paymentMethod} ${r.c.notes}`.toLowerCase().includes(q)) return false;
      if (category !== "all" && r.c.category !== category) return false;
      if (frequency !== "all" && r.c.frequency !== frequency) return false;
      if (status === "unpaid" && !(r.status === "unpaid" || r.status === "due_today" || r.status === "overdue")) return false;
      if (status === "paid" && r.status !== "paid") return false;
      if (status === "overdue" && r.status !== "overdue") return false;
      if (status === "inactive" && !(r.status === "inactive" || r.status === "ended")) return false;
      return true;
    });
  }, [rows, search, category, frequency, status]);
  const filtersActive = Boolean(search.trim()) || category !== "all" || frequency !== "all" || status !== "all";

  async function markPaid(r: Row) {
    if (!r.info.due) return;
    setBusy(r.c.id);
    try {
      await savePayment.mutateAsync({ values: { kind: "commitment", refId: r.c.id, dueDate: r.info.due, paidAt: today, amount: r.c.amount } });
      toast.success(`${r.c.name} marked as paid`, `${formatRM(r.c.amount)} for the payment due ${formatDate(r.info.due)}.`);
    } catch (err) {
      toast.error("Could not mark as paid", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function undoPaid(r: Row) {
    if (!r.lastPayment) return;
    setBusy(r.c.id);
    try {
      await removePayment.mutateAsync(r.lastPayment.id);
      toast.info(`${r.c.name} is unpaid again`, `The payment for ${formatDate(r.lastPayment.dueDate)} was removed.`);
    } catch (err) {
      toast.error("Could not undo the payment", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove(r: Row) {
    const ok = await confirm({
      title: `Delete ${r.c.name}?`,
      body: "The commitment and its payment history will be removed. Recorded expenses are not affected.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    setBusy(r.c.id);
    try {
      await removeCommitment.mutateAsync(r.c.id);
      toast.success("Commitment deleted");
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const addButton = (
    <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "commitment" })}>
      Add commitment
    </Button>
  );

  if (!data.commitments.length) {
    return (
      <>
        <PageHeader title="Commitments" description="Every loan, bill, policy and membership you have promised to pay — with what to set aside each month." actions={addButton} />
        <Card>
          <EmptyState
            icon={<CalendarClock className="size-6" />}
            title="No commitments recorded yet"
            description="Add your house and car instalments, insurance, utilities and other regular payments. Annual and quarterly items are converted to a monthly amount to reserve, so nothing catches you out."
            action={addButton}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Commitments"
        description="Every loan, bill, policy and membership you have promised to pay — with what to set aside each month so annual payments never catch you out."
        actions={addButton}
      />

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Monthly commitments"
          icon={<Repeat className="size-4" />}
          value={<AnimatedMoney value={totals.monthlyBilled} />}
          hint="Total of commitments billed every month"
        />
        <Stat
          delay={0.05}
          label="Annual commitments"
          icon={<CalendarClock className="size-4" />}
          value={<AnimatedMoney value={totals.annualTotal} />}
          hint={
            <>
              Yearly cost of all active commitments. {formatRM(totals.periodicAnnual)} of it is billed quarterly, half-yearly, annually or on a custom cycle.
            </>
          }
        />
        <Stat
          delay={0.1}
          label="Reserve each month"
          icon={<Wallet className="size-4" />}
          value={<AnimatedMoney value={totals.monthlyEquivalent} />}
          hint="Monthly equivalent of all commitments, including the monthly share of non-monthly payments"
        />
        <Stat
          delay={0.15}
          label="Income committed"
          icon={<Landmark className="size-4" />}
          value={committedShare === null ? "—" : <AnimatedNumber value={committedShare} format={(n) => `${n.toFixed(1)}%`} />}
          hint={committedShare === null ? "Record this month's income to see how much of it is committed." : income.basis}
        >
          {committedShare !== null && (
            <ProgressBar
              className="mt-3"
              value={committedShare}
              height={6}
              tone={committedShare > 60 ? "critical" : committedShare > 45 ? "warning" : "emerald"}
              label="Share of income committed"
            />
          )}
        </Stat>
      </div>

      {/* Status strip */}
      <FadeIn delay={0.2}>
        <Card className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between" padded>
          <div>
            <p className="text-[15px] font-semibold tracking-tight text-ink">Payment status</p>
            <p className="mt-0.5 text-[13px] text-ink-2">Where each active commitment stands in its current billing cycle.</p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:gap-3">
            {(
              [
                { key: "paid", label: "Paid", n: counts.paid, icon: CheckCircle2, color: "text-good", filter: "paid" },
                { key: "unpaid", label: "Unpaid", n: counts.unpaid, icon: Clock, color: "text-ink-2", filter: "unpaid" },
                { key: "overdue", label: "Overdue", n: counts.overdue, icon: AlertTriangle, color: counts.overdue ? "text-critical" : "text-ink-3", filter: "overdue" },
              ] as const
            ).map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setStatus(s.filter)}
                className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-line bg-glass px-3 py-2.5 text-left transition-colors hover:border-line-strong sm:min-w-[124px]"
              >
                <s.icon className={cn("size-[18px] shrink-0", s.color)} />
                <span className="min-w-0">
                  <span className="block text-[18px] font-semibold leading-none text-ink">{s.n}</span>
                  <span className="mt-1 block truncate text-[11.5px] text-ink-3">{s.label}</span>
                </span>
              </button>
            ))}
          </div>
        </Card>
      </FadeIn>

      {/* Timeline */}
      <FadeIn delay={0.25}>
        <Card className="mt-4">
          <CardHeader
            title="Payment timeline"
            subtitle="The next twelve months of payments. Select a month to see what falls due."
            action={
              <ul className="hidden items-center gap-4 sm:flex" aria-label="Legend">
                <li className="flex items-center gap-1.5 text-[12px] text-ink-2">
                  <span className="inline-block size-3 rounded-sm" style={{ background: "var(--series-1)" }} />
                  Monthly bills
                </li>
                <li className="flex items-center gap-1.5 text-[12px] text-ink-2">
                  <span className="inline-block size-3 rounded-sm" style={{ background: "var(--series-2)" }} />
                  Periodic &amp; one-time
                </li>
              </ul>
            }
          />
          <div className="scroll-thin -mx-1 overflow-x-auto px-1 pb-2">
            <div className="grid min-w-[720px] grid-cols-12 gap-1.5" role="tablist" aria-label="Months">
              {timeline.map((m, i) => {
                const selected = m.ym === activeMonth.ym;
                const regularH = (m.regular / timelineMax) * 96;
                const periodicH = (m.periodic / timelineMax) * 96;
                return (
                  <button
                    key={m.ym}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    title={`${monthLabel(m.ym, true)}: ${formatRM(m.total)} across ${m.items.length} payment${m.items.length === 1 ? "" : "s"}`}
                    onClick={() => setSelectedMonth(m.ym)}
                    className={cn(
                      "group flex flex-col items-center rounded-2xl border px-1 pb-2 pt-2.5 transition-colors",
                      selected ? "border-emerald/40 bg-emerald-soft" : "border-transparent hover:bg-glass-strong",
                    )}
                  >
                    <span className="tnum text-[11px] font-medium text-ink-2">{m.total > 0 ? formatRMCompact(m.total).replace("RM ", "") : "—"}</span>
                    <span className="mt-1.5 flex h-[108px] w-full items-end justify-center">
                      <span className="flex h-full w-[58%] max-w-[34px] flex-col justify-end gap-[2px]">
                        {m.periodic > 0 && (
                          <motion.span
                            className="w-full rounded-t-[4px]"
                            style={{ background: "var(--series-2)" }}
                            initial={{ height: 0 }}
                            animate={{ height: `${Math.max(periodicH, 3)}%` }}
                            transition={{ duration: 0.7, delay: 0.03 * i, ease: [0.16, 1, 0.3, 1] }}
                          />
                        )}
                        {m.regular > 0 && (
                          <motion.span
                            className="w-full"
                            style={{ background: "var(--series-1)", borderRadius: m.periodic > 0 ? 0 : "4px 4px 0 0" }}
                            initial={{ height: 0 }}
                            animate={{ height: `${Math.max(regularH, 3)}%` }}
                            transition={{ duration: 0.7, delay: 0.03 * i, ease: [0.16, 1, 0.3, 1] }}
                          />
                        )}
                        {m.total === 0 && <span className="h-[2px] w-full rounded bg-line-strong" />}
                      </span>
                    </span>
                    <span className={cn("mt-2 text-[12px] font-medium", selected ? "text-ink" : "text-ink-2")}>{monthShort(m.ym)}</span>
                    <span className="text-[10.5px] text-ink-3">{m.ym === ym ? "Now" : m.ym.slice(0, 4)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 border-t border-line pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-ink">{monthLabel(activeMonth.ym, true)}</p>
              <p className="text-[12.5px] text-ink-2">
                {activeMonth.items.length} payment{activeMonth.items.length === 1 ? "" : "s"} · <span className="tnum font-medium text-ink">{formatRM(activeMonth.total)}</span>
                {activeMonth.periodic > 0 && <> · {formatRM(activeMonth.periodic)} periodic</>}
              </p>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.ol
                key={activeMonth.ym}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="relative mt-3 flex flex-col"
              >
                {activeMonth.items.length === 0 && <li className="py-6 text-center text-[13px] text-ink-3">Nothing falls due this month.</li>}
                {activeMonth.items.map((o, i) => {
                  const meta = OCC_META[o.status];
                  const last = i === activeMonth.items.length - 1;
                  return (
                    <li key={o.key} className="relative flex gap-3 pb-3 last:pb-0">
                      <div className="flex w-11 shrink-0 flex-col items-center">
                        <span className="tnum text-[15px] font-semibold leading-none text-ink">{Number(o.date.slice(8, 10))}</span>
                        <span className="mt-0.5 text-[10.5px] uppercase tracking-wide text-ink-3">{formatDate(o.date, { year: false, weekday: true }).slice(0, 3)}</span>
                      </div>
                      <div className="relative flex w-3 shrink-0 justify-center">
                        <span className={cn("relative z-10 mt-1 size-2.5 rounded-full ring-4 ring-surface", meta.dot)} />
                        {!last && <span className="absolute bottom-[-12px] top-3 w-px bg-line-strong" />}
                      </div>
                      <button
                        type="button"
                        onClick={() => openForm({ kind: "commitment", record: o.c })}
                        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-glass-strong"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium text-ink">{o.c.name}</span>
                          <span className="block truncate text-[11.5px] text-ink-3">
                            {o.c.category} · {frequencyLabel(o.c.frequency, o.c.customMonths)}
                            {o.auto ? " · Auto debit" : ""}
                          </span>
                        </span>
                        <Badge tone={meta.tone} icon={<meta.icon className="size-3" />}>
                          {meta.label}
                        </Badge>
                        <span className="tnum w-[104px] shrink-0 text-right text-[13.5px] font-medium text-ink">{formatRM(o.c.amount)}</span>
                      </button>
                    </li>
                  );
                })}
              </motion.ol>
            </AnimatePresence>
          </div>
        </Card>
      </FadeIn>

      {/* Reminders + breakdown */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <FadeIn delay={0.3} className="h-full">
          <Card className="h-full">
            <CardHeader title="Upcoming payment reminders" subtitle="Unpaid commitments due within 30 days, overdue first." />
            {attention.length === 0 ? (
              <EmptyState
                className="py-8"
                icon={<CheckCircle2 className="size-6" />}
                title="Nothing needs paying right now"
                description="Every commitment due in the next 30 days is settled or on auto debit."
              />
            ) : (
              <ul className="flex flex-col gap-1.5">
                {attention.slice(0, 8).map((r) => {
                  const remind = r.c.reminderEnabled && r.info.daysUntil !== null && r.info.daysUntil <= r.c.reminderDays;
                  return (
                    <li key={r.c.id} className={cn("flex items-center gap-3 rounded-2xl border px-3 py-2.5", r.status === "overdue" ? "border-critical/25 bg-critical-soft" : remind ? "border-warning/25 bg-warning-soft" : "border-line bg-glass")}>
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl bg-glass-strong", r.status === "overdue" ? "text-critical" : remind ? "text-warning" : "text-ink-2")}>
                        {r.status === "overdue" ? <AlertTriangle className="size-[18px]" /> : remind ? <Bell className="size-[18px]" /> : <Clock className="size-[18px]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium text-ink">{r.c.name}</p>
                        <p className="truncate text-[12px] text-ink-2">
                          {r.status === "overdue" ? "Was due" : "Due"} {formatDate(r.info.due)} · {relativeDays(r.info.due!, today)}
                          {r.auto ? " · Auto debit" : ""}
                        </p>
                      </div>
                      <span className="tnum shrink-0 text-[13.5px] font-semibold text-ink">{formatRM(r.c.amount)}</span>
                      {!r.auto && (
                        <Button size="sm" variant="secondary" loading={busy === r.c.id} onClick={() => markPaid(r)}>
                          Mark paid
                        </Button>
                      )}
                    </li>
                  );
                })}
                {attention.length > 8 && <li className="px-1 pt-1 text-[12px] text-ink-3">+ {attention.length - 8} more in the list below</li>}
              </ul>
            )}
            {counts.overdue > 0 && (
              <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-critical">
                <AlertTriangle className="size-3.5" />
                {counts.overdue} overdue payment{counts.overdue === 1 ? "" : "s"} totalling {formatRM(counts.overdueAmount)}
              </p>
            )}
          </Card>
        </FadeIn>
        <FadeIn delay={0.35} className="h-full">
          <Card className="h-full">
            <CardHeader title="Where the monthly reserve goes" subtitle="Monthly equivalent of active commitments by category. Select one to filter the list." />
            <DonutChart
              slices={donut}
              totalLabel="Per month"
              selected={category === "all" ? null : category}
              onSelect={(label) => {
                if (label === "Other" && !categories.includes("Other")) return;
                setCategory((cur) => (cur === label ? "all" : label));
              }}
              empty="Add a recurring commitment to see the breakdown"
            />
          </Card>
        </FadeIn>
      </div>

      {/* List */}
      <FadeIn delay={0.4}>
        <Card className="mt-4" padded={false}>
          <div className="flex flex-col gap-3 border-b border-line p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">All commitments</h2>
                <p className="mt-0.5 text-[13px] text-ink-2">
                  {filtered.length} of {rows.length} shown, sorted by next payment date
                </p>
              </div>
              <Segmented<StatusFilter>
                size="sm"
                label="Payment status"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "all", label: "All" },
                  { value: "unpaid", label: "Unpaid" },
                  { value: "paid", label: "Paid" },
                  { value: "overdue", label: "Overdue" },
                  { value: "inactive", label: "Inactive" },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_200px_200px]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search commitments" aria-label="Search commitments" className="pl-10" />
              </div>
              <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
                <option value="all">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <Select value={frequency} onChange={(e) => setFrequency(e.target.value)} aria-label="Payment frequency">
                <option value="all">All frequencies</option>
                {FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Search className="size-6" />}
              title="No commitments match"
              description="Try a different search or clear the filters."
              action={
                filtersActive ? (
                  <Button
                    onClick={() => {
                      setSearch("");
                      setCategory("all");
                      setFrequency("all");
                      setStatus("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              <AnimatePresence initial={false}>
                {filtered.map((r) => (
                  <CommitmentRow
                    key={r.c.id}
                    row={r}
                    today={today}
                    busy={busy === r.c.id}
                    onPaid={() => markPaid(r)}
                    onUndo={() => undoPaid(r)}
                    onEdit={() => openForm({ kind: "commitment", record: r.c })}
                    onDelete={() => remove(r)}
                    onReceipt={() => openForm({ kind: "receipt", link: { type: "commitment", id: r.c.id, label: r.c.name } })}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </Card>
      </FadeIn>
    </>
  );
}

function CommitmentRow({
  row,
  today,
  busy,
  onPaid,
  onUndo,
  onEdit,
  onDelete,
  onReceipt,
}: {
  row: Row;
  today: string;
  busy: boolean;
  onPaid: () => void;
  onUndo: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReceipt: () => void;
}) {
  const { c, info, status, auto } = row;
  const Icon = CATEGORY_ICONS[c.category] ?? CalendarClock;
  const muted = status === "inactive" || status === "ended";
  const recurring = c.frequency !== "once";
  const nonMonthly = recurring && c.frequency !== "monthly";
  const canPay = !auto && Boolean(info.due) && (status === "overdue" || status === "due_today" || status === "unpaid");
  const canUndo = status === "paid" && row.lastPayment !== null;
  // For a one-time payment still ahead, spread the amount over the months left.
  const monthsToOnce = !recurring && info.due && info.due > today ? Math.max(1, diffMonthsYM(ymOf(today), ymOf(info.due))) : null;
  const paymentLabel = c.frequency === "annual" ? "Annual payment" : c.frequency === "once" ? "One-time payment" : `${frequencyLabel(c.frequency, c.customMonths)} payment`;

  return (
    <motion.li layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className={cn("p-4 sm:px-6 sm:py-5", muted && "opacity-70")}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", status === "overdue" ? "bg-critical-soft text-critical" : "bg-glass-strong text-ink-2")}>
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button type="button" onClick={onEdit} className="max-w-full truncate text-left text-[15px] font-semibold tracking-tight text-ink hover:text-emerald-bright">
                {c.name}
              </button>
              <StatusBadge status={status} auto={auto} />
              {c.isDemo && <Badge tone="gold">Demo</Badge>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-2">
              <span>{c.category}</span>
              <span className="text-ink-3">·</span>
              <span>{frequencyLabel(c.frequency, c.customMonths)}</span>
              {c.paymentMethod && (
                <>
                  <span className="text-ink-3">·</span>
                  <span>{c.paymentMethod}</span>
                </>
              )}
              <span className="text-ink-3">·</span>
              <span className="inline-flex items-center gap-1">
                {c.reminderEnabled ? <Bell className="size-3.5 text-gold" /> : <BellOff className="size-3.5 text-ink-3" />}
                {c.reminderEnabled ? (c.reminderDays === 0 ? "Reminder on the due date" : `Reminder ${c.reminderDays} day${c.reminderDays === 1 ? "" : "s"} before`) : "No reminder"}
              </span>
              {row.receipts > 0 && (
                <>
                  <span className="text-ink-3">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="size-3.5" />
                    {row.receipts} receipt{row.receipts === 1 ? "" : "s"}
                  </span>
                </>
              )}
            </p>
            {c.notes && <p className="mt-1 line-clamp-1 text-[12px] text-ink-3">{c.notes}</p>}
          </div>
        </div>

        <div className="flex items-end justify-between gap-4 pl-[52px] lg:block lg:shrink-0 lg:pl-0 lg:text-right">
          <div>
            <p className="tnum text-[17px] font-semibold tracking-tight text-ink">{formatRM(c.amount)}</p>
            <p className="text-[11.5px] text-ink-3">{perLabel(c)}</p>
          </div>
          <div className="text-right lg:mt-1.5">
            {info.due ? (
              <>
                <p className={cn("text-[12.5px] font-medium", status === "overdue" ? "text-critical" : "text-ink")}>
                  {status === "overdue" ? "Was due" : "Next"} {formatDate(info.due)}
                </p>
                <p className="text-[11.5px] text-ink-3">{relativeDays(info.due, today)}</p>
              </>
            ) : (
              <p className="text-[12.5px] text-ink-3">{status === "inactive" ? "Not running" : info.lastPaid ? `Paid ${formatDate(info.lastPaid)}` : "No further payments"}</p>
            )}
          </div>
        </div>
      </div>

      {(nonMonthly || monthsToOnce !== null) && !muted && (
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-2xl border border-gold/20 bg-gold-soft px-3.5 py-3 sm:grid-cols-4 lg:ml-[52px]">
          <MiniStat label={paymentLabel} value={formatRM(c.amount)} />
          {nonMonthly ? <MiniStat label="Monthly equivalent" value={formatRM(row.monthly)} /> : <MiniStat label="Months until due" value={String(monthsToOnce)} />}
          <MiniStat label="Next payment date" value={info.due ? formatDate(info.due) : "—"} />
          <MiniStat label="Amount to reserve monthly" value={formatRM(nonMonthly ? row.monthly : round2(c.amount / (monthsToOnce ?? 1)))} strong />
          {nonMonthly && c.frequency !== "annual" && (
            <p className="col-span-2 text-[11.5px] text-ink-3 sm:col-span-4">
              Costs <span className="tnum text-ink-2">{formatRM(row.yearly)}</span> over a full year.
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 lg:pl-[52px]">
        {canPay && (
          <Button size="sm" variant="primary" icon={<CheckCircle2 className="size-3.5" />} loading={busy} onClick={onPaid}>
            Mark {info.due ? formatDate(info.due, { year: false }) : ""} paid
          </Button>
        )}
        {canUndo && (
          <Button size="sm" variant="secondary" icon={<Undo2 className="size-3.5" />} loading={busy} onClick={onUndo}>
            Undo paid
          </Button>
        )}
        {auto && !muted && <span className="mr-1 text-[12px] text-ink-3">Marked paid automatically once due</span>}
        <span className="flex-1" />
        <IconButton label="Attach receipt" size="sm" onClick={onReceipt}>
          <Paperclip className="size-4" />
        </IconButton>
        <IconButton label="Edit commitment" size="sm" onClick={onEdit}>
          <Pencil className="size-4" />
        </IconButton>
        <IconButton label="Delete commitment" size="sm" onClick={onDelete} disabled={busy} className="hover:text-critical">
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </motion.li>
  );
}
