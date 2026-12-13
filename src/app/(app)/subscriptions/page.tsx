"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowDownCircle,
  Ban,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Copy,
  CreditCard,
  EyeOff,
  Gem,
  Layers,
  PauseCircle,
  Pencil,
  PiggyBank,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Subscription } from "@/db/schema";
import { errorMessage, useAppData, useRemove, useSave } from "@/lib/client/api";
import { BILLING_CYCLES, SUBSCRIPTION_USAGE } from "@/lib/constants";
import { addDays, addMonthsYM, formatDate, monthLabel, relativeDays, ymOf } from "@/lib/finance/dates";
import { formatRM, pct, round2 } from "@/lib/finance/format";
import { analyseSubscriptions, type SubscriptionFinding } from "@/lib/finance/insights";
import { nextRenewal, subscriptionAnnual, subscriptionMonthly } from "@/lib/finance/recurrence";
import { monthSummary, subscriptionTotals, topSlices, trailingAverages, type CategorySlice } from "@/lib/finance/summary";
import { DonutChart } from "@/components/charts/donut-chart";
import { useForms } from "@/components/forms/forms-context";
import { AnimatedMoney, AnimatedNumber, FadeIn, ProgressBar } from "@/components/ui/motion";
import { useConfirm, useToast } from "@/components/ui/overlay";
import { Badge, Button, Card, CardHeader, EmptyState, IconButton, Input, Notice, PageHeader, Segmented, Select, cn, type Tone } from "@/components/ui/primitives";

// ── Local helpers ───────────────────────────────────────────────────────────

const CYCLE_UNIT: Record<string, string> = { monthly: "month", quarterly: "quarter", annual: "year" };
const CYCLE_LABEL: Record<string, string> = Object.fromEntries(BILLING_CYCLES.map((c) => [c.value, c.label]));
const USAGE_LABEL: Record<string, string> = Object.fromEntries(SUBSCRIPTION_USAGE.map((u) => [u.value, u.label]));

const STATUS_META: Record<string, { label: string; tone: Tone; icon: LucideIcon }> = {
  active: { label: "Active", tone: "good", icon: CheckCircle2 },
  paused: { label: "Paused", tone: "warning", icon: PauseCircle },
  cancelled: { label: "Cancelled", tone: "neutral", icon: Ban },
};

const FINDING_META: Record<SubscriptionFinding["kind"], { label: string; tone: Tone; icon: LucideIcon }> = {
  unused: { label: "Possibly unused", tone: "warning", icon: EyeOff },
  duplicate: { label: "Possible overlap", tone: "info", icon: Copy },
  expensive: { label: "Expensive", tone: "gold", icon: Gem },
  downgrade: { label: "Downgrade option", tone: "emerald", icon: ArrowDownCircle },
  annual_saving: { label: "Billing saving", tone: "emerald", icon: PiggyBank },
};

type Row = { s: Subscription; monthly: number; yearly: number; renewal: string | null; share: number };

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

/** Monogram tile; the hue is derived from the name so each service keeps a stable look. */
function Monogram({ name, muted }: { name: string; muted?: boolean }) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span
      aria-hidden
      className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-[14px] font-semibold text-ink", muted && "grayscale")}
      style={{ background: `linear-gradient(135deg, hsl(${hash} 55% 42% / 0.55), hsl(${(hash + 40) % 360} 55% 28% / 0.35))` }}
    >
      {letters || "•"}
    </span>
  );
}

type StatusFilter = "all" | "active" | "paused" | "cancelled";

// ── Page ────────────────────────────────────────────────────────────────────

export default function SubscriptionsPage() {
  const app = useAppData().data!;
  const { data, today } = app;
  const { openForm } = useForms();
  const toast = useToast();
  const confirm = useConfirm();
  const save = useSave<Subscription>("subscriptions");
  const remove = useRemove("subscriptions");
  const [busy, setBusy] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [category, setCategory] = useState("all");
  const [cycle, setCycle] = useState("all");

  const ym = ymOf(today);
  const totals = useMemo(() => subscriptionTotals(data.subscriptions), [data.subscriptions]);
  const income = useMemo(() => {
    const current = monthSummary(data, ym).income;
    if (current > 0) return { amount: current, basis: `of ${monthLabel(ym, true)} income recorded so far` };
    const avg = trailingAverages(data, addMonthsYM(ym, -1), 3);
    if (avg.income > 0) return { amount: avg.income, basis: `of your average monthly income (last ${avg.months} month${avg.months === 1 ? "" : "s"} with data)` };
    return { amount: 0, basis: "" };
  }, [data, ym]);
  const incomeShare = income.amount > 0 ? pct(totals.monthly, income.amount) : null;

  const rows = useMemo<Row[]>(() => {
    const order: Record<string, number> = { active: 0, paused: 1, cancelled: 2 };
    return data.subscriptions
      .map((s) => {
        const monthly = subscriptionMonthly(s);
        return { s, monthly, yearly: subscriptionAnnual(s), renewal: nextRenewal(s, today), share: s.status === "active" ? pct(monthly, totals.monthly) : 0 };
      })
      .sort((a, b) => (order[a.s.status] ?? 3) - (order[b.s.status] ?? 3) || b.monthly - a.monthly || a.s.name.localeCompare(b.s.name));
  }, [data.subscriptions, today, totals.monthly]);
  const byId = useMemo(() => new Map(data.subscriptions.map((s) => [s.id, s])), [data.subscriptions]);

  const donut = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const r of rows) {
      if (r.s.status !== "active") continue;
      const cur = map.get(r.s.category) ?? { amount: 0, count: 0 };
      cur.amount += r.monthly;
      cur.count += 1;
      map.set(r.s.category, cur);
    }
    const slices: CategorySlice[] = [...map.entries()]
      .map(([cat, v]) => ({ category: cat, amount: round2(v.amount), count: v.count, share: pct(v.amount, totals.monthly) }))
      .sort((a, b) => b.amount - a.amount);
    return topSlices(slices, 6).map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} subscription${s.count === 1 ? "" : "s"}` }));
  }, [rows, totals.monthly]);

  const renewals = useMemo(() => {
    const limit = addDays(today, 60);
    return rows.filter((r) => r.renewal && r.renewal <= limit).sort((a, b) => (a.renewal ?? "").localeCompare(b.renewal ?? ""));
  }, [rows, today]);
  const renewalsTotal = round2(renewals.reduce((t, r) => t + r.s.price, 0));

  const findings = useMemo(() => analyseSubscriptions(data.subscriptions, income.amount), [data.subscriptions, income.amount]);
  // Count each subscription once even when several findings point at it.
  const potentialSaving = useMemo(() => {
    const droppable = new Set<string>();
    for (const f of findings) {
      if (f.potentialAnnualSaving <= 0) continue;
      if (f.kind === "unused") droppable.add(f.subscriptionIds[0]);
      else if (f.kind === "duplicate") {
        const members = f.subscriptionIds.map((id) => byId.get(id)).filter((s): s is Subscription => Boolean(s));
        const cheapest = members.sort((a, b) => subscriptionMonthly(a) - subscriptionMonthly(b))[0];
        if (cheapest) droppable.add(cheapest.id);
      }
    }
    let total = 0;
    for (const id of droppable) {
      const s = byId.get(id);
      if (s) total += subscriptionAnnual(s);
    }
    const other = findings.filter((f) => f.kind !== "unused" && f.kind !== "duplicate").reduce((t, f) => t + f.potentialAnnualSaving, 0);
    return round2(total + other);
  }, [findings, byId]);

  const categories = useMemo(() => [...new Set(data.subscriptions.map((s) => s.category))].sort(), [data.subscriptions]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !`${r.s.name} ${r.s.provider} ${r.s.category} ${r.s.paymentMethod} ${r.s.notes}`.toLowerCase().includes(q)) return false;
      if (status !== "all" && r.s.status !== status) return false;
      if (category !== "all" && r.s.category !== category) return false;
      if (cycle !== "all" && r.s.billingCycle !== cycle) return false;
      return true;
    });
  }, [rows, search, status, category, cycle]);
  const filtersActive = Boolean(search.trim()) || status !== "all" || category !== "all" || cycle !== "all";

  async function setSubscriptionStatus(s: Subscription, next: "active" | "cancelled") {
    if (next === "cancelled") {
      const ok = await confirm({
        title: `Mark ${s.name} as cancelled?`,
        body: (
          <>
            This only updates your records — remember to cancel with {s.provider || "the provider"} as well. It stops counting towards your costs from today and frees about{" "}
            <strong>{formatRM(subscriptionMonthly(s))}</strong> a month.
          </>
        ),
        confirmLabel: "Mark as cancelled",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(s.id);
    try {
      await save.mutateAsync({ id: s.id, values: { status: next } });
      if (next === "cancelled") toast.success(`${s.name} marked as cancelled`, `About ${formatRM(subscriptionAnnual(s))} a year no longer counted.`);
      else toast.success(`${s.name} is active again`);
    } catch (err) {
      toast.error("Could not update the subscription", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function del(s: Subscription) {
    const ok = await confirm({
      title: `Delete ${s.name}?`,
      body: "The subscription is removed from your records, including past months. To keep its history, mark it as cancelled instead.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    setBusy(s.id);
    try {
      await remove.mutateAsync(s.id);
      toast.success("Subscription deleted");
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const addButton = (
    <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "subscription" })}>
      Add subscription
    </Button>
  );

  if (!data.subscriptions.length) {
    return (
      <>
        <PageHeader title="Subscriptions" description="Every recurring digital and physical subscription, what it really costs and when it renews." actions={addButton} />
        <Card>
          <EmptyState
            icon={<Repeat className="size-6" />}
            title="No subscriptions tracked yet"
            description="Add ChatGPT, Claude, Netflix, iCloud and the rest. You will see the true monthly and yearly cost, upcoming renewals, and which ones may not be earning their keep."
            action={addButton}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Subscriptions" description="Every recurring digital and physical subscription, what it really costs and when it renews." actions={addButton} />

      {/* Spending dashboard */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Monthly cost"
          icon={<Wallet className="size-4" />}
          value={<AnimatedMoney value={totals.monthly} />}
          hint={`${totals.activeCount} active subscription${totals.activeCount === 1 ? "" : "s"}, annual and quarterly plans included at their monthly equivalent`}
        />
        <Stat delay={0.05} label="Yearly cost" icon={<CalendarDays className="size-4" />} value={<AnimatedMoney value={totals.annual} />} hint="What all active subscriptions cost over twelve months at today's prices" />
        <Stat
          delay={0.1}
          label="Annual plans, per month"
          icon={<Layers className="size-4" />}
          value={<AnimatedMoney value={totals.annualBilledMonthlyEquivalent} />}
          hint="Monthly equivalent of subscriptions billed once a year — set this aside so renewals are covered"
        />
        <Stat
          delay={0.15}
          label="Share of income"
          icon={<CreditCard className="size-4" />}
          value={incomeShare === null ? "—" : <AnimatedNumber value={incomeShare} format={(n) => `${n.toFixed(1)}%`} />}
          hint={incomeShare === null ? "Record this month's income to see what share goes to subscriptions." : income.basis}
        >
          {incomeShare !== null && (
            <ProgressBar className="mt-3" value={(incomeShare / 10) * 100} marker={50} height={6} tone={incomeShare > 5 ? "warning" : "emerald"} label="Subscriptions as a share of income, on a 0 to 10% scale" />
          )}
          {incomeShare !== null && <p className="mt-1.5 text-[11px] text-ink-3">Scale 0–10% · marker at the 5% guide</p>}
        </Stat>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-5">
        <FadeIn delay={0.2} className="h-full xl:col-span-3">
          <Card className="h-full">
            <CardHeader title="Where subscription money goes" subtitle="Monthly equivalent of active subscriptions by category. Select one to filter the list." />
            <DonutChart
              slices={donut}
              totalLabel="Per month"
              selected={category === "all" ? null : category}
              onSelect={(label) => {
                if (!categories.includes(label)) return;
                setCategory((cur) => (cur === label ? "all" : label));
              }}
              empty="No active subscriptions"
            />
          </Card>
        </FadeIn>
        <FadeIn delay={0.25} className="h-full xl:col-span-2">
          <Card className="h-full">
            <CardHeader
              title="Upcoming renewals"
              subtitle={renewals.length ? `${renewals.length} in the next 60 days · ${formatRM(renewalsTotal)} to be charged` : "Next 60 days"}
            />
            {renewals.length === 0 ? (
              <EmptyState className="py-8" icon={<CalendarClock className="size-6" />} title="No renewals in the next 60 days" />
            ) : (
              <ul className="scroll-thin -mr-2 flex max-h-[300px] flex-col gap-1 overflow-y-auto pr-2">
                {renewals.map((r) => {
                  const soon = r.renewal! <= addDays(today, 7);
                  return (
                    <li key={r.s.id}>
                      <button
                        type="button"
                        onClick={() => openForm({ kind: "subscription", record: r.s })}
                        className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-glass-strong"
                      >
                        <span className={cn("flex w-11 shrink-0 flex-col items-center rounded-xl border py-1", soon ? "border-warning/30 bg-warning-soft" : "border-line bg-glass")}>
                          <span className="text-[15px] font-semibold leading-none text-ink">{Number(r.renewal!.slice(8, 10))}</span>
                          <span className="mt-0.5 text-[10px] uppercase tracking-wide text-ink-3">{formatDate(r.renewal, { year: false }).split(" ")[1]}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium text-ink">{r.s.name}</span>
                          <span className="block truncate text-[12px] text-ink-2">
                            Renews {relativeDays(r.renewal!, today)} · {CYCLE_LABEL[r.s.billingCycle] ?? r.s.billingCycle}
                          </span>
                        </span>
                        <span className="tnum shrink-0 text-[13.5px] font-semibold text-ink">{formatRM(r.s.price)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </FadeIn>
      </div>

      {/* Smart review */}
      <FadeIn delay={0.3}>
        <Card className="mt-4">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Sparkles className="size-4 text-gold" />
                Smart review
              </span>
            }
            subtitle="Rule-based checks on your active subscriptions: unused, overlapping and expensive services."
            action={
              <Link href="/advisor?insight=subscription_review">
                <Button variant="gold" size="sm" icon={<Sparkles className="size-3.5" />}>
                  Ask AI for a deeper review
                </Button>
              </Link>
            }
          />
          {findings.length === 0 ? (
            <Notice tone="good" icon={<CheckCircle2 className="size-[18px]" />} title="Nothing stands out">
              No unused, overlapping or unusually expensive subscriptions were detected. Keep the “how often do you use it” field up to date so this check stays meaningful.
            </Notice>
          ) : (
            <>
              {potentialSaving > 0 && (
                <div className="mb-4 flex flex-col gap-1 rounded-2xl border border-gold/25 bg-gold-soft px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[12.5px] font-medium text-ink-2">Potential saving if you act on these</p>
                    <p className="mt-0.5 text-[12px] text-ink-3">An estimate from today&apos;s prices, assuming you cancel the flagged unused service and the cheapest of each overlapping set.</p>
                  </div>
                  <p className="shrink-0 text-[22px] font-semibold tracking-tight text-gold">
                    <AnimatedMoney value={potentialSaving} decimals={false} />
                    <span className="ml-1 text-[12.5px] font-medium text-ink-2">/ year (est.)</span>
                  </p>
                </div>
              )}
              <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {findings.map((f, i) => {
                  const meta = FINDING_META[f.kind];
                  const members = f.subscriptionIds.map((id) => byId.get(id)).filter((s): s is Subscription => Boolean(s));
                  const single = members.length === 1 ? members[0] : null;
                  return (
                    <li key={`${f.kind}-${i}`} className="flex flex-col rounded-2xl border border-line bg-glass p-4">
                      <div className="flex items-start justify-between gap-3">
                        <Badge tone={meta.tone} icon={<meta.icon className="size-3" />}>
                          {meta.label}
                        </Badge>
                        {f.potentialAnnualSaving > 0 && (
                          <span className="tnum shrink-0 text-[12.5px] font-medium text-ink">
                            ≈ {formatRM(f.potentialAnnualSaving, { decimals: false })} <span className="font-normal text-ink-3">/ year</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-2.5 text-sm font-semibold text-ink">{f.title}</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{f.detail}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {members.length <= 5 &&
                          members.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => openForm({ kind: "subscription", record: s })}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-glass-strong px-2 py-1 text-[12px] text-ink transition-colors hover:border-line-strong"
                              title={`Open ${s.name}`}
                            >
                              <Pencil className="size-3 text-ink-3" />
                              {s.name}
                              <span className="tnum text-ink-3">{formatRM(subscriptionMonthly(s), { decimals: false })}/mo</span>
                            </button>
                          ))}
                        {single && f.kind === "unused" && (
                          <Button size="sm" variant="danger" className="ml-auto" loading={busy === single.id} onClick={() => setSubscriptionStatus(single, "cancelled")}>
                            Mark as cancelled
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {!app.integrations.ai.configured && (
            <p className="mt-3 text-[12px] text-ink-3">
              The checks above work without AI. For a written review, add an Anthropic API key in{" "}
              <Link href="/settings" className="text-emerald-bright underline underline-offset-2">
                Settings
              </Link>
              .
            </p>
          )}
        </Card>
      </FadeIn>

      {/* List */}
      <FadeIn delay={0.35}>
        <div className="mt-6 flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold tracking-tight text-ink">All subscriptions</h2>
              <p className="mt-0.5 text-[13px] text-ink-2">
                {filtered.length} of {rows.length} shown, most expensive first
              </p>
            </div>
            <Segmented<StatusFilter>
              size="sm"
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "All" },
                { value: "active", label: "Active" },
                { value: "paused", label: "Paused" },
                { value: "cancelled", label: "Cancelled" },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_200px_180px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search subscriptions" aria-label="Search subscriptions" className="pl-10" />
            </div>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Select value={cycle} onChange={(e) => setCycle(e.target.value)} aria-label="Billing cycle">
              <option value="all">All billing cycles</option>
              {BILLING_CYCLES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <Card className="mt-3">
            <EmptyState
              icon={<Search className="size-6" />}
              title="No subscriptions match"
              description="Try a different search or clear the filters."
              action={
                filtersActive ? (
                  <Button
                    onClick={() => {
                      setSearch("");
                      setStatus("all");
                      setCategory("all");
                      setCycle("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence initial={false} mode="popLayout">
              {filtered.map((r) => (
                <SubscriptionCard
                  key={r.s.id}
                  row={r}
                  today={today}
                  busy={busy === r.s.id}
                  onEdit={() => openForm({ kind: "subscription", record: r.s })}
                  onCancel={() => setSubscriptionStatus(r.s, "cancelled")}
                  onReactivate={() => setSubscriptionStatus(r.s, "active")}
                  onDelete={() => del(r.s)}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </FadeIn>
    </>
  );
}

function SubscriptionCard({
  row,
  today,
  busy,
  onEdit,
  onCancel,
  onReactivate,
  onDelete,
}: {
  row: Row;
  today: string;
  busy: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onReactivate: () => void;
  onDelete: () => void;
}) {
  const { s } = row;
  const meta = STATUS_META[s.status] ?? STATUS_META.active;
  const active = s.status === "active";
  const unit = CYCLE_UNIT[s.billingCycle] ?? s.billingCycle;
  return (
    <motion.li
      layout
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className={cn("glass flex flex-col rounded-[20px] p-5", !active && "opacity-75")}
    >
      <div className="flex items-start gap-3">
        <Monogram name={s.name} muted={!active} />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onEdit} className="block max-w-full truncate text-left text-[15px] font-semibold tracking-tight text-ink hover:text-emerald-bright">
            {s.name}
          </button>
          <p className="truncate text-[12.5px] text-ink-2">{s.provider || s.category}</p>
        </div>
        <Badge tone={meta.tone} icon={<meta.icon className="size-3" />}>
          {meta.label}
        </Badge>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-[22px] font-semibold leading-none tracking-tight text-ink">
            {formatRM(s.price)}
            <span className="ml-1 text-[12.5px] font-medium text-ink-3">/ {unit}</span>
          </p>
          {s.billingCycle !== "monthly" ? (
            <p className="mt-1.5 text-[12px] text-gold">
              ≈ <span className="tnum">{formatRM(row.monthly)}</span> a month
            </p>
          ) : (
            <p className="mt-1.5 text-[12px] text-ink-3">
              <span className="tnum">{formatRM(row.yearly)}</span> a year
            </p>
          )}
        </div>
        <div className="text-right">
          {active && row.renewal ? (
            <>
              <p className="text-[12.5px] font-medium text-ink">Renews {formatDate(row.renewal)}</p>
              <p className="text-[11.5px] text-ink-3">{relativeDays(row.renewal, today)}</p>
            </>
          ) : s.status === "cancelled" ? (
            <p className="text-[12.5px] text-ink-3">{s.cancelledDate ? `Cancelled ${formatDate(s.cancelledDate)}` : "Cancelled"}</p>
          ) : (
            <p className="text-[12.5px] text-ink-3">Not renewing while paused</p>
          )}
        </div>
      </div>

      {active && (
        <div className="mt-3">
          <ProgressBar value={row.share} height={4} tone="emerald" label={`${s.name} share of subscription spend`} />
          <p className="mt-1 text-[11px] text-ink-3">{row.share.toFixed(0)}% of your monthly subscription spend</p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Badge>{s.category}</Badge>
        {s.paymentMethod && <Badge icon={<CreditCard className="size-3" />}>{s.paymentMethod}</Badge>}
        <Badge tone={s.usage === "rarely" ? "warning" : "neutral"} icon={s.usage === "rarely" ? <EyeOff className="size-3" /> : undefined}>
          Use: {USAGE_LABEL[s.usage] ?? s.usage}
        </Badge>
        {s.isDemo && <Badge tone="gold">Demo</Badge>}
      </div>
      {s.notes && <p className="mt-2 line-clamp-2 text-[12px] text-ink-3">{s.notes}</p>}

      <div className="flex-1" />
      <div className="mt-4 border-t border-line pt-3">
        <div className="flex w-full items-center gap-1.5">
          {s.status === "cancelled" || s.status === "paused" ? (
            <Button size="sm" variant="secondary" icon={<RotateCcw className="size-3.5" />} loading={busy} onClick={onReactivate}>
              Reactivate
            </Button>
          ) : (
            <Button size="sm" variant="secondary" icon={<Ban className="size-3.5" />} loading={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          <span className="flex-1" />
          <IconButton label="Edit subscription" size="sm" onClick={onEdit}>
            <Pencil className="size-4" />
          </IconButton>
          <IconButton label="Delete subscription" size="sm" onClick={onDelete} disabled={busy} className="hover:text-critical">
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      </div>
    </motion.li>
  );
}
