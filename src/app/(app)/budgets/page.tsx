"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Lightbulb, Pencil, PieChart, Plus, Sparkles, Trash2 } from "lucide-react";
import type { Budget } from "@/db/schema";
import { errorMessage, useAppData, useRemove, useSave } from "@/lib/client/api";
import { useCategories } from "@/lib/client/categories";
import { addMonthsYM, daysInMonth, monthEnd, monthLabel, monthStart, parts, ymOf } from "@/lib/finance/dates";
import { formatPct, formatRM } from "@/lib/finance/format";
import { budgetRecommendations, type BudgetRecommendation } from "@/lib/finance/insights";
import { budgetStatuses, categoryBreakdown, type BudgetLevel, type BudgetStatus } from "@/lib/finance/summary";
import { Badge, Button, Card, CardHeader, EmptyState, Field, IconButton, MoneyInput, Notice, PageHeader, Select, Textarea, cn } from "@/components/ui/primitives";
import { AnimatedMoney, FadeIn, ProgressBar, RingProgress } from "@/components/ui/motion";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { parseAmount } from "@/components/forms/shared";

const LEVELS: Record<BudgetLevel, { label: string; tone: "good" | "warning" | "critical"; bar: "emerald" | "warning" | "critical"; ring: string }> = {
  ok: { label: "On track", tone: "good", bar: "emerald", ring: "var(--emerald)" },
  warn75: { label: "75% used", tone: "warning", bar: "warning", ring: "var(--warning)" },
  warn90: { label: "90% used", tone: "warning", bar: "warning", ring: "var(--warning)" },
  over: { label: "Over budget", tone: "critical", bar: "critical", ring: "var(--critical)" },
};

function LevelBadge({ level }: { level: BudgetLevel }) {
  const meta = LEVELS[level];
  const Icon = level === "ok" ? CheckCircle2 : level === "over" ? AlertCircle : AlertTriangle;
  return (
    <Badge tone={meta.tone} icon={<Icon className="size-3" />}>
      {meta.label}
    </Badge>
  );
}

type FormState = { record?: Budget; category?: string; amount?: number } | null;

export default function BudgetsPage() {
  const app = useAppData().data!;
  const data = app.data;
  const currentYM = ymOf(app.today);
  const [ym, setYm] = useState(currentYM);
  const [form, setFormState] = useState<FormState>(null);
  const [formKey, setFormKey] = useState(0);
  // A fresh key per opening resets the form; closing keeps it mounted so the exit animation plays.
  const setForm = (next: FormState) => {
    if (next) setFormKey((k) => k + 1);
    setFormState(next);
  };
  const [applying, setApplying] = useState<string | null>(null);
  const save = useSave("budgets");
  const remove = useRemove("budgets");
  const toast = useToast();
  const confirm = useConfirm();

  const statuses = useMemo(() => budgetStatuses(data, ym), [data, ym]);
  const totals = useMemo(() => {
    const budgeted = statuses.reduce((t, s) => t + s.budget.amount, 0);
    const spent = statuses.reduce((t, s) => t + s.spent, 0);
    return { budgeted, spent, remaining: budgeted - spent, used: budgeted > 0 ? (spent / budgeted) * 100 : 0 };
  }, [statuses]);
  const unbudgeted = useMemo(() => {
    const have = new Set(data.budgets.map((b) => b.category));
    return categoryBreakdown(data.expenses, { from: monthStart(ym), to: monthEnd(ym) }).filter((c) => !have.has(c.category));
  }, [data, ym]);
  const unbudgetedTotal = unbudgeted.reduce((t, c) => t + c.amount, 0);
  const recommendations = useMemo(() => budgetRecommendations(data, currentYM), [data, currentYM]);
  const alerts = statuses.filter((s) => s.level !== "ok");

  // How far through the month we are — shown as a pace marker on the current month's bars.
  const pace = ym === currentYM ? (parts(app.today).d / daysInMonth(parts(app.today).y, parts(app.today).m)) * 100 : undefined;
  const overallLevel: BudgetLevel = totals.used > 100 ? "over" : totals.used >= 90 ? "warn90" : totals.used >= 75 ? "warn75" : "ok";

  async function apply(rec: BudgetRecommendation, quiet = false) {
    const existing = data.budgets.find((b) => b.category === rec.category);
    setApplying(rec.category);
    try {
      await save.mutateAsync({ id: existing?.id, values: existing ? { amount: rec.suggested } : { category: rec.category, amount: rec.suggested } });
      if (!quiet) toast.success(`${rec.category} budget set to ${formatRM(rec.suggested, { decimals: false })}`);
      return true;
    } catch (err) {
      toast.error(`Could not update ${rec.category}`, errorMessage(err));
      return false;
    } finally {
      setApplying(null);
    }
  }

  async function applyAll() {
    const ok = await confirm({
      title: "Apply all recommended budgets?",
      body: `This sets ${recommendations.length} budget${recommendations.length === 1 ? "" : "s"} to the suggested amounts. You can still edit each one afterwards.`,
      confirmLabel: "Apply all",
    });
    if (!ok) return;
    let done = 0;
    for (const rec of recommendations) if (await apply(rec, true)) done++;
    if (done) toast.success(`${done} budget${done === 1 ? "" : "s"} updated`);
  }

  async function del(b: Budget) {
    const ok = await confirm({ title: `Delete the ${b.category} budget?`, body: "Your recorded expenses are not affected.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await remove.mutateAsync(b.id);
      toast.success("Budget deleted");
    } catch (err) {
      toast.error("Could not delete the budget", errorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader
        title="Budgets"
        description="Set a monthly limit for each spending category and see how actual spending compares. Budgets cover recorded expenses; commitments and subscriptions are tracked separately."
        actions={
          <>
            <Link href="/advisor?insight=budget_recommendations">
              <Button variant="gold" icon={<Sparkles className="size-4" />}>
                Ask AI for budget advice
              </Button>
            </Link>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>
              Add budget
            </Button>
          </>
        }
      />

      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-glass p-1">
          <IconButton label="Previous month" size="sm" onClick={() => setYm(addMonthsYM(ym, -1))}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <span className="min-w-[132px] text-center text-sm font-medium text-ink">{monthLabel(ym, true)}</span>
          <IconButton label="Next month" size="sm" disabled={ym >= currentYM} onClick={() => setYm(addMonthsYM(ym, 1))}>
            <ChevronRight className="size-4" />
          </IconButton>
        </div>
        {ym !== currentYM && (
          <Button size="sm" variant="ghost" onClick={() => setYm(currentYM)}>
            Back to this month
          </Button>
        )}
      </div>

      {data.budgets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<PieChart className="size-6" />}
            title="No budgets yet"
            description={
              recommendations.length
                ? "Start from the recommendations below, which are calculated from your own spending history, or add a budget by hand."
                : "Add a monthly limit for a category such as Food & Beverage or Petrol. You will be alerted at 75%, 90% and when a budget is exceeded."
            }
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>
                Add your first budget
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <FadeIn>
            <Card className="mb-5">
              <div className="flex flex-col items-center gap-6 sm:flex-row sm:gap-8">
                <RingProgress value={totals.used} size={148} stroke={12} color={LEVELS[overallLevel].ring} label={`${Math.round(totals.used)}% of total budget used`}>
                  <span className="text-[26px] font-semibold tracking-tight text-ink">{formatPct(totals.used)}</span>
                  <span className="text-[11.5px] text-ink-3">used</span>
                </RingProgress>
                <div className="grid w-full flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <p className="text-[12.5px] text-ink-2">Total budgeted</p>
                    <AnimatedMoney value={totals.budgeted} decimals={false} className="mt-1 block text-[24px] font-semibold tracking-tight text-ink" />
                    <p className="mt-0.5 text-[12px] text-ink-3">
                      {statuses.length} categor{statuses.length === 1 ? "y" : "ies"} · {monthLabel(ym)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12.5px] text-ink-2">Actual spending</p>
                    <AnimatedMoney value={totals.spent} decimals={false} className="mt-1 block text-[24px] font-semibold tracking-tight text-ink" />
                    <p className="mt-0.5 text-[12px] text-ink-3">in budgeted categories</p>
                  </div>
                  <div>
                    <p className="text-[12.5px] text-ink-2">{totals.remaining >= 0 ? "Remaining" : "Over budget by"}</p>
                    <AnimatedMoney
                      value={Math.abs(totals.remaining)}
                      decimals={false}
                      className={cn("mt-1 block text-[24px] font-semibold tracking-tight", totals.remaining >= 0 ? "text-emerald-bright" : "text-critical")}
                    />
                    <div className="mt-1">
                      <LevelBadge level={overallLevel} />
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </FadeIn>

          {alerts.length > 0 && (
            <div className="mb-5 flex flex-col gap-2.5">
              {alerts.map((s) => (
                <BudgetAlert key={s.budget.id} status={s} month={monthLabel(ym, true)} />
              ))}
            </div>
          )}

          <Card className="mb-5">
            <CardHeader
              title="Category budgets"
              subtitle={pace !== undefined ? "The thin marker on each bar shows how far through the month we are." : `Final figures for ${monthLabel(ym, true)}.`}
            />
            <ul className="flex flex-col divide-y divide-line">
              <AnimatePresence initial={false}>
                {statuses.map((s, i) => (
                  <motion.li
                    key={s.budget.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.03 }}
                    className="py-4 first:pt-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{s.budget.category}</p>
                      <LevelBadge level={s.level} />
                      <div className="flex items-center">
                        <IconButton label={`Edit ${s.budget.category} budget`} size="sm" onClick={() => setForm({ record: s.budget })}>
                          <Pencil className="size-3.5" />
                        </IconButton>
                        <IconButton label={`Delete ${s.budget.category} budget`} size="sm" onClick={() => del(s.budget)}>
                          <Trash2 className="size-3.5" />
                        </IconButton>
                      </div>
                    </div>
                    <ProgressBar className="mt-2.5" value={s.used} tone={LEVELS[s.level].bar} marker={pace} label={`${s.budget.category}: ${Math.round(Math.min(s.used, 999))}% of budget used`} />
                    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px]">
                      <span className="text-ink-2">
                        <span className="tnum font-medium text-ink">{formatRM(s.spent)}</span> spent of{" "}
                        <span className="tnum font-medium text-ink">{formatRM(s.budget.amount)}</span>
                      </span>
                      <span className="tnum text-ink-2">
                        {s.remaining >= 0 ? `${formatRM(s.remaining)} remaining` : `${formatRM(-s.remaining)} over`} · {formatPct(Math.min(s.used, 999))} used
                      </span>
                    </div>
                    {s.budget.notes && <p className="mt-1 text-[12px] text-ink-3">{s.budget.notes}</p>}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </Card>
        </>
      )}

      {unbudgeted.length > 0 && (
        <Card className="mb-5 mt-5">
          <CardHeader
            title="Unbudgeted spending"
            subtitle={`${formatRM(unbudgetedTotal)} spent in ${monthLabel(ym, true)} across categories that have no budget.`}
          />
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {unbudgeted.map((c) => (
              <li key={c.category} className="flex items-center gap-3 rounded-xl border border-line bg-glass px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-ink">{c.category}</p>
                  <p className="text-[12px] text-ink-3">
                    {c.count} transaction{c.count === 1 ? "" : "s"}
                  </p>
                </div>
                <span className="tnum text-[13.5px] font-medium text-ink">{formatRM(c.amount)}</span>
                <Button size="sm" onClick={() => setForm({ category: c.category, amount: Math.ceil(c.amount / 10) * 10 })}>
                  Set budget
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className={cn(data.budgets.length === 0 && unbudgeted.length === 0 && "mt-5")}>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Lightbulb className="size-4 text-gold" /> Recommended budgets
            </span>
          }
          subtitle="Calculated by the app from up to six previous months of your recorded spending: the monthly average plus a 10% buffer, rounded up. These are suggestions, not targets you must meet."
          action={
            recommendations.length > 1 ? (
              <Button size="sm" variant="secondary" onClick={applyAll} disabled={applying !== null}>
                Apply all
              </Button>
            ) : undefined
          }
        />
        {recommendations.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-ink-3">
            {data.expenses.length === 0
              ? "Record at least two months of expenses and recommendations will appear here."
              : "No changes to suggest — your budgets already match how you spend, or there is not yet two months of history to learn from."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {recommendations.map((rec) => (
              <li key={rec.category} className="rounded-2xl border border-line bg-glass p-4">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-medium text-ink">{rec.category}</p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{rec.reason}</p>
                    <p className="mt-1 text-[12px] text-ink-3">
                      Based on {rec.monthsExamined} month{rec.monthsExamined === 1 ? "" : "s"} · average {formatRM(rec.average, { decimals: false })} · highest month{" "}
                      {formatRM(rec.peak, { decimals: false })}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-[11.5px] text-ink-3">Current</p>
                      <p className="tnum text-[14px] font-medium text-ink-2">{rec.currentBudget === null ? "None" : formatRM(rec.currentBudget, { decimals: false })}</p>
                    </div>
                    <ChevronRight className="size-4 text-ink-3" aria-hidden />
                    <div className="text-right">
                      <p className="text-[11.5px] text-ink-3">Suggested</p>
                      <p className="tnum text-[15px] font-semibold text-ink">{formatRM(rec.suggested, { decimals: false })}</p>
                    </div>
                    <Button size="sm" variant="primary" loading={applying === rec.category} disabled={applying !== null && applying !== rec.category} onClick={() => apply(rec)}>
                      Apply
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <BudgetForm key={formKey} state={form} onClose={() => setForm(null)} budgets={data.budgets} />
    </div>
  );
}

function BudgetAlert({ status, month }: { status: BudgetStatus; month: string }) {
  const { budget, spent, used, level } = status;
  const over = level === "over";
  return (
    <Notice
      tone={over ? "critical" : "warning"}
      icon={over ? <AlertCircle className="size-[18px]" /> : <AlertTriangle className="size-[18px]" />}
      title={
        over
          ? `${budget.category} is over budget`
          : level === "warn90"
            ? `${budget.category} has used more than 90% of its budget`
            : `${budget.category} has used more than 75% of its budget`
      }
    >
      {over
        ? `${formatRM(spent)} spent against a ${formatRM(budget.amount)} budget in ${month} — ${formatRM(spent - budget.amount)} over.`
        : `${formatRM(spent)} of ${formatRM(budget.amount)} spent in ${month} (${formatPct(used)}). ${formatRM(budget.amount - spent)} left.`}
    </Notice>
  );
}

function BudgetForm({ state, onClose, budgets }: { state: FormState; onClose: () => void; budgets: Budget[] }) {
  const record = state?.record;
  const cats = useCategories();
  const save = useSave("budgets");
  const toast = useToast();
  const [category, setCategory] = useState(record?.category ?? state?.category ?? "");
  const [amount, setAmount] = useState(record ? String(record.amount) : state?.amount ? String(state.amount) : "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const taken = new Set(budgets.filter((b) => b.id !== record?.id).map((b) => b.category));
  const groups = cats.expenseGroups.map((g) => ({ group: g.group, categories: g.categories.filter((c) => !taken.has(c)) })).filter((g) => g.categories.length);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseAmount(amount);
    if (!category) return setError("Choose a category.");
    if (!Number.isFinite(value) || value <= 0) return setError("Enter a monthly amount greater than zero.");
    setError(null);
    try {
      await save.mutateAsync({ id: record?.id, values: { category, amount: value, notes } });
      toast.success(record ? "Budget updated" : "Budget added", `${category}: ${formatRM(value)} a month`);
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
      title={record ? `Edit ${record.category} budget` : "Add budget"}
      description="A monthly spending limit for one category."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="budget-form" loading={save.isPending}>
            {record ? "Save changes" : "Add budget"}
          </Button>
        </>
      }
    >
      <form id="budget-form" onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Category" htmlFor="budget-category">
          <Select id="budget-category" value={category} onChange={(e) => setCategory(e.target.value)} disabled={Boolean(record)}>
            <option value="">Choose a category…</option>
            {category && !groups.some((g) => g.categories.includes(category)) && <option value={category}>{category}</option>}
            {groups.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Monthly budget" htmlFor="budget-amount">
          <MoneyInput id="budget-amount" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />
        </Field>
        <Field label="Notes" htmlFor="budget-notes" optional>
          <Textarea id="budget-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
        </Field>
        {error && <p className="text-[13px] text-critical">{error}</p>}
      </form>
    </Modal>
  );
}
