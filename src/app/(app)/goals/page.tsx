"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  History,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
  Trophy,
} from "lucide-react";
import type { Goal, GoalContribution } from "@/db/schema";
import { GOAL_TYPES } from "@/lib/constants";
import { errorMessage, useAppData, useRemove, useSave } from "@/lib/client/api";
import { formatDate, monthLabel, ymOf } from "@/lib/finance/dates";
import { formatPct, formatRM, round2 } from "@/lib/finance/format";
import { goalPlan, type GoalPlan } from "@/lib/finance/insights";
import { overview } from "@/lib/finance/summary";
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, MoneyInput, Notice, PageHeader, Select, Textarea, cn, type Tone } from "@/components/ui/primitives";
import { AnimatedMoney, FadeIn, ProgressBar, RingProgress } from "@/components/ui/motion";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { FormGrid, parseAmount } from "@/components/forms/shared";

const STATUS: Record<GoalPlan["status"], { label: string; tone: Tone; icon: typeof Trophy }> = {
  achieved: { label: "Goal reached", tone: "gold", icon: Trophy },
  on_track: { label: "On track", tone: "good", icon: CheckCircle2 },
  behind: { label: "Behind plan", tone: "warning", icon: AlertTriangle },
  overdue: { label: "Past target date", tone: "critical", icon: AlertCircle },
  no_date: { label: "No target date", tone: "neutral", icon: CalendarDays },
  no_plan: { label: "No plan yet", tone: "neutral", icon: Clock },
};

const typeLabel = (type: string) => GOAL_TYPES.find((t) => t.value === type)?.label ?? "Other";

/** The plan for a goal in one or two plain sentences. All figures are calculated from the goal's own numbers. */
function planLines(plan: GoalPlan): string[] {
  const g = plan.goal;
  if (plan.status === "achieved") return ["You have reached this target. Well done."];
  const lines: string[] = [];
  if (plan.status === "overdue") {
    lines.push(`The target date has passed with ${formatRM(plan.remaining)} still to save. Set a new date or adjust the target.`);
  } else if (g.targetDate && plan.requiredMonthly !== null) {
    const by = monthLabel(ymOf(g.targetDate));
    const gap = round2(plan.requiredMonthly - g.monthlyContribution);
    let line = `Save ${formatRM(plan.requiredMonthly)} a month to reach this by ${by}`;
    if (g.monthlyContribution <= 0) line += ". No monthly contribution is planned yet.";
    else if (gap > 0.005) line += ` — ${formatRM(gap)} more than the ${formatRM(g.monthlyContribution)} you planned.`;
    else line += ` — your planned ${formatRM(g.monthlyContribution)} covers it.`;
    lines.push(line);
  } else if (g.monthlyContribution <= 0) {
    lines.push("Add a target date or a monthly contribution and the app will work out a plan.");
  }
  if (plan.projectedYM && plan.status !== "overdue") {
    lines.push(`At ${formatRM(g.monthlyContribution)} a month you would get there in ${monthLabel(plan.projectedYM)}.`);
  }
  return lines;
}

type ContributionState = { goal: Goal; mode: "add" | "withdraw" } | null;

export default function GoalsPage() {
  const app = useAppData().data!;
  const data = app.data;
  const today = app.today;
  const [goalForm, setGoalFormState] = useState<{ record?: Goal } | null>(null);
  const [goalKey, setGoalKey] = useState(0);
  const [contribution, setContributionState] = useState<ContributionState>(null);
  const [contributionKey, setContributionKey] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const removeGoal = useRemove("goals");
  const removeContribution = useRemove("goal-contributions");
  const toast = useToast();
  const confirm = useConfirm();

  const openGoal = (state: { record?: Goal }) => {
    setGoalKey((k) => k + 1);
    setGoalFormState(state);
  };
  const openContribution = (state: NonNullable<ContributionState>) => {
    setContributionKey((k) => k + 1);
    setContributionState(state);
  };

  const plans = useMemo(() => data.goals.map((g) => goalPlan(g, today)), [data.goals, today]);
  const summary = useMemo(() => {
    const saved = plans.reduce((t, p) => t + p.goal.currentAmount, 0);
    const target = plans.reduce((t, p) => t + p.goal.targetAmount, 0);
    const open = plans.filter((p) => p.status !== "achieved");
    const dated = open.filter((p) => p.requiredMonthly !== null && p.status !== "overdue");
    return {
      saved: round2(saved),
      target: round2(target),
      progress: target > 0 ? Math.min(100, (saved / target) * 100) : 0,
      required: round2(dated.reduce((t, p) => t + (p.requiredMonthly ?? 0), 0)),
      datedCount: dated.length,
      planned: round2(open.reduce((t, p) => t + p.goal.monthlyContribution, 0)),
      achieved: plans.length - open.length,
      overdue: open.filter((p) => p.status === "overdue").length,
    };
  }, [plans]);
  const month = useMemo(() => overview(data, ymOf(today), today), [data, today]);
  // Until most of this month's income has been recorded, compare against a typical month instead.
  const typicalSurplus = month.typicalSavingsRate === null ? 0 : Math.round(month.typicalIncome * month.typicalSavingsRate) / 100;
  const available = month.incomePending ? typicalSurplus : month.availableBalance;
  const hasIncome = month.incomePending || month.month.income > 0;

  async function deleteGoal(goal: Goal) {
    const ok = await confirm({
      title: `Delete “${goal.name}”?`,
      body: "The goal and its contribution history will be removed. Its saved balance will no longer count towards your total savings.",
      confirmLabel: "Delete goal",
      danger: true,
    });
    if (!ok) return;
    try {
      await removeGoal.mutateAsync(goal.id);
      toast.success("Goal deleted");
    } catch (err) {
      toast.error("Could not delete the goal", errorMessage(err));
    }
  }

  async function deleteContribution(c: GoalContribution) {
    const ok = await confirm({
      title: "Remove this entry?",
      body: `The goal's saved balance will be ${c.amount >= 0 ? "reduced" : "increased"} by ${formatRM(Math.abs(c.amount))}.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    try {
      await removeContribution.mutateAsync(c.id);
      toast.success("Entry removed");
    } catch (err) {
      toast.error("Could not remove the entry", errorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader
        title="Financial Goals"
        description="Set savings targets, track progress and see exactly how much to put aside each month to reach each one on time."
        actions={
          <>
            <Link href="/advisor?insight=savings_plan">
              <Button variant="gold" icon={<Sparkles className="size-4" />}>
                Ask AI for a savings plan
              </Button>
            </Link>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openGoal({})}>
              Add goal
            </Button>
          </>
        }
      />

      {plans.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target className="size-6" />}
            title="No goals yet"
            description="Create a goal such as an emergency fund, a holiday, a new laptop or a house deposit. The app calculates the monthly saving needed to reach it by your target date."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openGoal({})}>
                Create your first goal
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <FadeIn>
            <Card className="mb-5">
              <div className="flex flex-col items-center gap-6 md:flex-row md:gap-8">
                <RingProgress value={summary.progress} size={148} stroke={12} color="var(--gold)" label={`${Math.round(summary.progress)}% of all goal targets saved`}>
                  <span className="text-[26px] font-semibold tracking-tight text-ink">{formatPct(summary.progress)}</span>
                  <span className="text-[11.5px] text-ink-3">of all targets</span>
                </RingProgress>
                <div className="grid w-full flex-1 grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
                  <SummaryStat label="Saved across goals" value={summary.saved} hint={`${plans.length} goal${plans.length === 1 ? "" : "s"}${summary.achieved ? ` · ${summary.achieved} reached` : ""}`} accent />
                  <SummaryStat label="Total targets" value={summary.target} hint={`${formatRM(Math.max(0, summary.target - summary.saved), { decimals: false })} still to save`} />
                  <SummaryStat
                    label="Needed each month"
                    value={summary.required}
                    hint={summary.datedCount ? `to hit ${summary.datedCount} target date${summary.datedCount === 1 ? "" : "s"} — calculated` : "no dated goals in progress"}
                  />
                  <SummaryStat label="Planned each month" value={summary.planned} hint="your contributions as entered" />
                </div>
              </div>
            </Card>
          </FadeIn>

          {summary.required > 0 && (
            <FundingNotice required={summary.required} planned={summary.planned} available={available} hasIncome={hasIncome} month={monthLabel(ymOf(today), true)} typicalMonths={month.incomePending ? month.typicalIncomeMonths : 0} />
          )}
          {summary.overdue > 0 && (
            <Notice className="mb-5" tone="warning" icon={<AlertTriangle className="size-[18px]" />} title={`${summary.overdue} goal${summary.overdue === 1 ? " is" : "s are"} past the target date`}>
              These are left out of the monthly figure above. Edit the goal to set a new date or a new target.
            </Notice>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {plans.map((plan, i) => (
              <FadeIn key={plan.goal.id} delay={Math.min(i, 6) * 0.05}>
                <GoalCard
                  plan={plan}
                  contributions={data.goalContributions.filter((c) => c.goalId === plan.goal.id)}
                  expanded={expanded === plan.goal.id}
                  onToggle={() => setExpanded(expanded === plan.goal.id ? null : plan.goal.id)}
                  onEdit={() => openGoal({ record: plan.goal })}
                  onDelete={() => deleteGoal(plan.goal)}
                  onContribute={(mode) => openContribution({ goal: plan.goal, mode })}
                  onDeleteContribution={deleteContribution}
                />
              </FadeIn>
            ))}
          </div>

          <p className="mt-5 text-[12px] leading-relaxed text-ink-3">
            Monthly figures are simple calculations: the amount still to save divided by the whole months left until the target date. They do not assume any
            investment return or interest.
          </p>
        </>
      )}

      <GoalForm key={`goal-${goalKey}`} state={goalForm} onClose={() => setGoalFormState(null)} today={today} />
      <ContributionForm key={`contribution-${contributionKey}`} state={contribution} onClose={() => setContributionState(null)} today={today} />
    </div>
  );
}

function SummaryStat({ label, value, hint, accent }: { label: string; value: number; hint: string; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[12.5px] text-ink-2">{label}</p>
      <AnimatedMoney value={value} decimals={false} className={cn("mt-1 block text-[22px] font-semibold tracking-tight", accent ? "text-gradient-gold" : "text-ink")} />
      <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{hint}</p>
    </div>
  );
}

function FundingNotice({
  required,
  planned,
  available,
  hasIncome,
  month,
  typicalMonths,
}: {
  required: number;
  planned: number;
  available: number;
  hasIncome: boolean;
  month: string;
  /** Above zero when the comparison uses an average of complete months because this month's income is mostly still to come */
  typicalMonths: number;
}) {
  const typical = typicalMonths > 0;
  const period = typical ? "in a typical month" : "this month";
  const basis = typical
    ? `Most of ${month}'s income has not been recorded yet, so this uses your typical monthly surplus — the average of the last ${typicalMonths} complete month${typicalMonths === 1 ? "" : "s"} (income minus spending, commitments and subscriptions). That surplus`
    : `${month}'s available balance (recorded income minus recorded spending, commitments and subscriptions so far)`;
  if (!hasIncome) {
    return (
      <Notice className="mb-5" tone="info" icon={<Clock className="size-[18px]" />} title={`Your goals need ${formatRM(required)} a month`}>
        No income has been recorded for {month} yet, so the app cannot tell whether that fits your cash flow. Record your income to see the comparison.
      </Notice>
    );
  }
  if (available >= required) {
    return (
      <Notice className="mb-5" tone="good" icon={<CheckCircle2 className="size-[18px]" />} title={`The ${formatRM(required)} a month your goals need fits ${period}`}>
        {basis} is {formatRM(available)}, which leaves {formatRM(available - required)} after funding every dated goal.
        {planned + 0.005 < required && ` Your planned contributions total ${formatRM(planned)}, so raise them by ${formatRM(required - planned)} to stay on schedule.`}
      </Notice>
    );
  }
  return (
    <Notice
      className="mb-5"
      tone="warning"
      icon={<AlertTriangle className="size-[18px]" />}
      title={`Your goals need ${formatRM(required)} a month — more than is available ${period}`}
    >
      {basis} is {formatRM(available)}, a shortfall of {formatRM(required - available)}.{" "}
      {typical ? "On that basis" : "The month is still in progress, so this can change — but as things stand"} you would need to reduce spending, extend a target date or
      lower a target to fund every goal on time.
    </Notice>
  );
}

function GoalCard({
  plan,
  contributions,
  expanded,
  onToggle,
  onEdit,
  onDelete,
  onContribute,
  onDeleteContribution,
}: {
  plan: GoalPlan;
  contributions: GoalContribution[];
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onContribute: (mode: "add" | "withdraw") => void;
  onDeleteContribution: (c: GoalContribution) => void;
}) {
  const g = plan.goal;
  const status = STATUS[plan.status];
  const StatusIcon = status.icon;
  const achieved = plan.status === "achieved";
  const lines = planLines(plan);

  return (
    <Card className={cn("relative overflow-hidden", achieved && "border-gold/30")}>
      {achieved && <Celebration />}
      <div className="relative flex items-start gap-4 sm:gap-5">
        <RingProgress value={plan.progress} size={104} stroke={9} color={achieved ? "var(--gold)" : "var(--emerald)"} label={`${g.name}: ${Math.round(plan.progress)}% saved`} className="shrink-0">
          {achieved ? (
            <motion.span initial={{ scale: 0.4, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.5 }}>
              <Trophy className="size-7 text-gold" aria-hidden />
            </motion.span>
          ) : (
            <span className="text-[20px] font-semibold tracking-tight text-ink">{formatPct(plan.progress)}</span>
          )}
        </RingProgress>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-[16px] font-semibold tracking-tight text-ink">{g.name}</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-3">{typeLabel(g.type)}</p>
            </div>
            <div className="flex shrink-0 items-center">
              <IconButton label={`Edit ${g.name}`} size="sm" onClick={onEdit}>
                <Pencil className="size-3.5" />
              </IconButton>
              <IconButton label={`Delete ${g.name}`} size="sm" onClick={onDelete}>
                <Trash2 className="size-3.5" />
              </IconButton>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2">
            <AnimatedMoney value={g.currentAmount} decimals={false} className="text-[22px] font-semibold tracking-tight text-ink" />
            <span className="text-[13px] text-ink-2">of {formatRM(g.targetAmount, { decimals: false })}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={status.tone} icon={<StatusIcon className="size-3" />}>
              {status.label}
            </Badge>
            {!achieved && <Badge>{formatRM(plan.remaining, { decimals: false })} to go</Badge>}
          </div>
        </div>
      </div>

      <ProgressBar className="relative mt-4" value={plan.progress} tone={achieved ? "gold" : "emerald"} height={6} label={`${g.name} progress`} />

      <dl className="relative mt-4 grid grid-cols-3 gap-3 text-[12.5px]">
        <div>
          <dt className="text-ink-3">Target date</dt>
          <dd className="mt-0.5 font-medium text-ink">{g.targetDate ? formatDate(g.targetDate, { year: true }) : "Not set"}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Planned monthly</dt>
          <dd className="tnum mt-0.5 font-medium text-ink">{g.monthlyContribution > 0 ? formatRM(g.monthlyContribution, { decimals: false }) : "Not set"}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Needed monthly</dt>
          <dd className="tnum mt-0.5 font-medium text-ink">
            {achieved || plan.requiredMonthly === null || plan.status === "overdue" ? "—" : formatRM(plan.requiredMonthly, { decimals: false })}
          </dd>
        </div>
      </dl>

      {lines.length > 0 && (
        <div className={cn("relative mt-4 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed", achieved ? "border-gold/25 bg-gold-soft text-ink" : "border-line bg-glass text-ink-2")}>
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {g.notes && <p className="relative mt-3 text-[12.5px] leading-relaxed text-ink-3">{g.notes}</p>}

      <div className="relative mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => onContribute("add")}>
          Add contribution
        </Button>
        <Button size="sm" icon={<Minus className="size-3.5" />} onClick={() => onContribute("withdraw")} disabled={g.currentAmount <= 0}>
          Withdraw
        </Button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] text-ink-2 transition-colors hover:bg-glass-strong hover:text-ink"
        >
          <History className="size-3.5" />
          History ({contributions.length})
          <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="relative overflow-hidden">
            <div className="mt-4 border-t border-line pt-3">
              {contributions.length === 0 ? (
                <p className="py-3 text-center text-[12.5px] text-ink-3">
                  No contributions recorded yet. The saved balance was entered directly on the goal.
                </p>
              ) : (
                <ul className="scroll-thin flex max-h-64 flex-col overflow-y-auto">
                  {contributions.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 border-b border-line/60 py-2 last:border-0">
                      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", c.amount >= 0 ? "bg-emerald-soft text-emerald-bright" : "bg-glass-strong text-ink-2")}>
                        {c.amount >= 0 ? <Plus className="size-3.5" /> : <Minus className="size-3.5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] text-ink">
                          {c.amount >= 0 ? "Contribution" : "Withdrawal"}
                          {c.note && <span className="text-ink-2"> · {c.note}</span>}
                        </p>
                        <p className="text-[11.5px] text-ink-3">{formatDate(c.date, { year: true })}</p>
                      </div>
                      <span className="tnum text-[13px] font-medium text-ink">{formatRM(c.amount, { sign: true })}</span>
                      <IconButton label="Remove this entry" size="sm" onClick={() => onDeleteContribution(c)}>
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

/** A soft gold glow and a few rising sparks behind a completed goal. Plays once. */
function Celebration() {
  const sparks = [
    { left: "12%", delay: 0.2, size: 5 },
    { left: "30%", delay: 0.55, size: 4 },
    { left: "52%", delay: 0.35, size: 6 },
    { left: "71%", delay: 0.7, size: 4 },
    { left: "88%", delay: 0.45, size: 5 },
  ];
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <motion.div
        className="absolute -right-16 -top-20 size-56 rounded-full"
        style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--gold) 26%, transparent), transparent 70%)" }}
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
      />
      {sparks.map((s) => (
        <motion.span
          key={s.left}
          className="absolute bottom-6 rounded-full bg-gold"
          style={{ left: s.left, width: s.size, height: s.size }}
          initial={{ opacity: 0, y: 0, scale: 0.4 }}
          animate={{ opacity: [0, 0.9, 0], y: -150, scale: [0.4, 1, 0.6] }}
          transition={{ duration: 1.8, delay: s.delay, ease: "easeOut" }}
        />
      ))}
    </div>
  );
}

function GoalForm({ state, onClose, today }: { state: { record?: Goal } | null; onClose: () => void; today: string }) {
  const record = state?.record;
  const save = useSave("goals");
  const toast = useToast();
  const [name, setName] = useState(record?.name ?? "");
  const [type, setType] = useState<string>(record?.type ?? "emergency");
  const [target, setTarget] = useState(record ? String(record.targetAmount) : "");
  const [current, setCurrent] = useState(record ? String(record.currentAmount) : "");
  const [targetDate, setTargetDate] = useState(record?.targetDate ?? "");
  const [monthly, setMonthly] = useState(record && record.monthlyContribution > 0 ? String(record.monthlyContribution) : "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const targetValue = parseAmount(target);
  const currentValue = current.trim() === "" ? 0 : parseAmount(current);
  const monthlyValue = monthly.trim() === "" ? 0 : parseAmount(monthly);

  // Live preview of the plan using the same engine as the goal cards.
  const preview = useMemo(() => {
    if (!Number.isFinite(targetValue) || targetValue <= 0 || !Number.isFinite(currentValue) || !Number.isFinite(monthlyValue)) return null;
    const draft = {
      id: "preview",
      userId: "",
      createdAt: "",
      updatedAt: "",
      isDemo: false,
      name,
      type,
      targetAmount: targetValue,
      currentAmount: currentValue,
      targetDate: targetDate || null,
      monthlyContribution: monthlyValue,
      notes: "",
    } satisfies Goal;
    return planLines(goalPlan(draft, today));
  }, [name, type, targetValue, currentValue, monthlyValue, targetDate, today]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the goal a name.");
    if (!Number.isFinite(targetValue) || targetValue <= 0) return setError("Enter a target amount greater than zero.");
    if (!Number.isFinite(currentValue) || currentValue < 0) return setError("Current savings cannot be negative.");
    if (!Number.isFinite(monthlyValue) || monthlyValue < 0) return setError("Monthly contribution cannot be negative.");
    setError(null);
    try {
      await save.mutateAsync({
        id: record?.id,
        values: { name: name.trim(), type, targetAmount: targetValue, currentAmount: currentValue, targetDate: targetDate || null, monthlyContribution: monthlyValue, notes },
      });
      toast.success(record ? "Goal updated" : "Goal created", name.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal
      open={state !== null}
      onClose={onClose}
      title={record ? "Edit goal" : "New goal"}
      description="Enter the target and what you have saved so far. A target date lets the app calculate the monthly saving needed."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="goal-form" loading={save.isPending}>
            {record ? "Save changes" : "Create goal"}
          </Button>
        </>
      }
    >
      <form id="goal-form" onSubmit={submit} className="flex flex-col gap-4">
        <FormGrid>
          <Field label="Goal name" htmlFor="goal-name">
            <Input id="goal-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency fund" maxLength={200} data-autofocus />
          </Field>
          <Field label="Type" htmlFor="goal-type">
            <Select id="goal-type" value={type} onChange={(e) => setType(e.target.value)}>
              {GOAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Target amount" htmlFor="goal-target">
            <MoneyInput id="goal-target" value={target} onChange={(e) => setTarget(e.target.value)} />
          </Field>
          <Field label="Current savings" htmlFor="goal-current" hint={record ? "To record money going in or out with a date, use Add contribution instead." : "What you have already set aside for this goal."}>
            <MoneyInput id="goal-current" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="Target date" htmlFor="goal-date" optional>
            <Input id="goal-date" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </Field>
          <Field label="Monthly contribution" htmlFor="goal-monthly" optional hint="What you plan to put in each month.">
            <MoneyInput id="goal-monthly" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
          </Field>
        </FormGrid>
        <Field label="Notes" htmlFor="goal-notes" optional>
          <Textarea id="goal-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </Field>
        {preview && preview.length > 0 && (
          <div className="rounded-xl border border-emerald/20 bg-emerald-soft px-3.5 py-3 text-[13px] leading-relaxed text-ink">
            <p className="mb-0.5 text-[11.5px] font-medium uppercase tracking-wide text-emerald-bright">Calculated plan</p>
            {preview.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {error && <p className="text-[13px] text-critical">{error}</p>}
      </form>
    </Modal>
  );
}

function ContributionForm({ state, onClose, today }: { state: ContributionState; onClose: () => void; today: string }) {
  const save = useSave("goal-contributions");
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const goal = state?.goal;
  const withdraw = state?.mode === "withdraw";
  const value = parseAmount(amount);
  const after = goal && Number.isFinite(value) ? round2(goal.currentAmount + (withdraw ? -value : value)) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!goal) return;
    if (!Number.isFinite(value) || value <= 0) return setError("Enter an amount greater than zero.");
    if (withdraw && value > goal.currentAmount + 0.005) return setError(`You can withdraw at most ${formatRM(goal.currentAmount)} from this goal.`);
    if (!date) return setError("Choose a date.");
    setError(null);
    try {
      await save.mutateAsync({ values: { goalId: goal.id, amount: withdraw ? -value : value, date, note } });
      const reached = !withdraw && goal.currentAmount < goal.targetAmount && goal.currentAmount + value >= goal.targetAmount;
      if (reached) toast.success(`Goal reached: ${goal.name}`, `You have saved the full ${formatRM(goal.targetAmount, { decimals: false })}.`);
      else toast.success(withdraw ? "Withdrawal recorded" : "Contribution added", `${goal.name}: ${formatRM(withdraw ? -value : value, { sign: true })}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal
      open={state !== null}
      onClose={onClose}
      size="sm"
      title={withdraw ? "Withdraw from goal" : "Add contribution"}
      description={goal ? `${goal.name} — ${formatRM(goal.currentAmount)} saved of ${formatRM(goal.targetAmount)}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="contribution-form" loading={save.isPending}>
            {withdraw ? "Record withdrawal" : "Add contribution"}
          </Button>
        </>
      }
    >
      <form id="contribution-form" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={withdraw ? "Amount to withdraw" : "Amount"} htmlFor="contribution-amount">
          <MoneyInput id="contribution-amount" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />
        </Field>
        <Field label="Date" htmlFor="contribution-date">
          <Input id="contribution-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="contribution-note" optional>
          <Input id="contribution-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={withdraw ? "e.g. Car repair" : "e.g. Bonus top-up"} />
        </Field>
        {after !== null && value > 0 && (
          <p className="text-[12.5px] text-ink-2">
            Saved balance after this entry: <span className="tnum font-medium text-ink">{formatRM(Math.max(0, after))}</span>
          </p>
        )}
        <p className="text-[12px] leading-relaxed text-ink-3">
          This updates the goal's saved balance only. It is not recorded as an income or expense transaction.
        </p>
        {error && <p className="text-[13px] text-critical">{error}</p>}
      </form>
    </Modal>
  );
}
