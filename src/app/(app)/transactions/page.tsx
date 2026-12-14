"use client";

import Link from "next/link";
import { Suspense, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Download,
  FileCheck2,
  Paperclip,
  Pencil,
  Plus,
  Receipt as ReceiptIcon,
  Repeat,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Expense, Income } from "@/db/schema";
import { errorMessage, useAppData, useRemove } from "@/lib/client/api";
import { useCategories } from "@/lib/client/categories";
import { exportDoc, type ExportFormat } from "@/lib/client/export";
import { useForms } from "@/components/forms/forms-context";
import { TrendChart } from "@/components/charts/trend-chart";
import { DonutChart } from "@/components/charts/donut-chart";
import { AnimatedMoney, FadeIn, ProgressBar } from "@/components/ui/motion";
import { Badge, Button, Card, CardHeader, EmptyState, Field, IconButton, Input, PageHeader, Segmented, Select, cn } from "@/components/ui/primitives";
import { useConfirm, useToast } from "@/components/ui/overlay";
import { PAYMENT_METHODS } from "@/lib/constants";
import { addMonthsYM, formatDate, monthEnd, monthLabel, monthShort, monthStart, previousRange, resolveRange, ymOf, type DateRange, type RangePreset } from "@/lib/finance/dates";
import { changePct, formatPct, formatRM, round2 } from "@/lib/finance/format";
import { unusualSpending } from "@/lib/finance/insights";
import { budgetStatuses, categoryBreakdown, incomeBreakdown, inRange, topSlices } from "@/lib/finance/summary";

type TxType = "expense" | "income" | "all";
type Period = RangePreset | "all_time";
type Row = { kind: "expense"; record: Expense } | { kind: "income"; record: Income };

const PERIODS: { value: Period; label: string }[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_3_months", label: "Last 3 months" },
  { value: "last_6_months", label: "Last 6 months" },
  { value: "this_year", label: "This year" },
  { value: "all_time", label: "All time" },
  { value: "custom", label: "Custom range" },
];

const PAGE = 60;

function rowTitle(r: Row): string {
  return r.kind === "expense" ? r.record.name : r.record.description;
}

function Toggle({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-medium transition-colors",
        active ? "border-emerald/40 bg-emerald-soft text-emerald-bright" : "border-line bg-glass text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function TransactionsInner() {
  const params = useSearchParams();
  const app = useAppData().data!;
  const { data, today } = app;
  const { openForm } = useForms();
  const cats = useCategories();
  const toast = useToast();
  const confirm = useConfirm();
  const removeExpense = useRemove("expenses");
  const removeIncome = useRemove("incomes");
  const ym = ymOf(today);

  const initialType = params.get("type");
  const [type, setType] = useState<TxType>(initialType === "income" || initialType === "all" ? initialType : "expense");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [period, setPeriod] = useState<Period>(params.get("category") ? "last_6_months" : "this_month");
  const [custom, setCustom] = useState<DateRange>({ from: monthStart(ym), to: today });
  const [category, setCategory] = useState(params.get("category") ?? "");
  const [method, setMethod] = useState("");
  const [taxOnly, setTaxOnly] = useState(false);
  const [recurringOnly, setRecurringOnly] = useState(false);
  const [noReceipt, setNoReceipt] = useState(false);
  const [sort, setSort] = useState<"date_desc" | "date_asc" | "amount_desc" | "amount_asc">("date_desc");
  const [showFilters, setShowFilters] = useState(Boolean(params.get("category")));
  const [showAnalysis, setShowAnalysis] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const range: DateRange | null = useMemo(() => (period === "all_time" ? null : resolveRange(period, today, custom)), [period, today, custom]);

  const receiptIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of data.receipts) if (r.linkedId && (r.linkedType === "expense" || r.linkedType === "income")) set.add(r.linkedId);
    return set;
  }, [data.receipts]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Row[] = [];
    if (type !== "income") {
      for (const e of data.expenses) {
        if (range && !inRange(e.date, range)) continue;
        if (category && e.category !== category) continue;
        if (method && e.paymentMethod !== method) continue;
        if (taxOnly && !e.taxDeductible) continue;
        if (recurringOnly && !e.recurring && !e.recurringParentId) continue;
        if (noReceipt && receiptIds.has(e.id)) continue;
        if (q && !`${e.name} ${e.merchant} ${e.category} ${e.notes} ${e.paymentMethod} ${e.amount}`.toLowerCase().includes(q)) continue;
        out.push({ kind: "expense", record: e });
      }
    }
    if (type !== "expense" && !taxOnly && !method) {
      for (const i of data.incomes) {
        if (range && !inRange(i.date, range)) continue;
        if (category && i.category !== category) continue;
        if (recurringOnly && !i.recurring && !i.recurringParentId) continue;
        if (noReceipt && receiptIds.has(i.id)) continue;
        if (q && !`${i.description} ${i.source} ${i.category} ${i.notes} ${i.amount}`.toLowerCase().includes(q)) continue;
        out.push({ kind: "income", record: i });
      }
    }
    const dir = sort.endsWith("asc") ? 1 : -1;
    out.sort((a, b) =>
      sort.startsWith("date")
        ? dir * (a.record.date.localeCompare(b.record.date) || a.record.createdAt.localeCompare(b.record.createdAt))
        : dir * (a.record.amount - b.record.amount),
    );
    return out;
  }, [data.expenses, data.incomes, type, range, category, method, taxOnly, recurringOnly, noReceipt, query, sort, receiptIds]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let largest = 0;
    for (const r of rows) {
      if (r.kind === "income") income += r.record.amount;
      else expense += r.record.amount;
      largest = Math.max(largest, r.record.amount);
    }
    return { income: round2(income), expense: round2(expense), largest, count: rows.length };
  }, [rows]);

  const activeFilters = [category, method, taxOnly, recurringOnly, noReceipt].filter(Boolean).length;
  const categoryOptions = type === "income" ? cats.income : type === "expense" ? cats.expense : [...cats.expense, ...cats.income.filter((c) => !cats.expense.includes(c))];

  function resetFilters() {
    setCategory("");
    setMethod("");
    setTaxOnly(false);
    setRecurringOnly(false);
    setNoReceipt(false);
    setQuery("");
  }

  async function remove(r: Row) {
    const ok = await confirm({
      title: `Delete this ${r.kind}?`,
      body: `"${rowTitle(r)}" for ${formatRM(r.record.amount)} on ${formatDate(r.record.date, { year: true })} will be removed permanently.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await (r.kind === "expense" ? removeExpense : removeIncome).mutateAsync(r.record.id);
      toast.success(`${r.kind === "expense" ? "Expense" : "Income"} deleted`);
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    }
  }

  async function runExport(format: ExportFormat) {
    setExporting(format);
    try {
      const label = range ? `${formatDate(range.from, { year: true })} – ${formatDate(range.to, { year: true })}` : "All time";
      await exportDoc(
        {
          filename: `transactions-${range ? `${range.from}_${range.to}` : "all"}`,
          title: "Transactions",
          subtitle: label,
          meta: [
            ["Period", label],
            ["Records", String(rows.length)],
            ["Total income", formatRM(totals.income)],
            ["Total expenses", formatRM(totals.expense)],
          ],
          sections: [
            {
              title: "Transactions",
              columns: [
                { key: "date", header: "Date", type: "date" },
                { key: "type", header: "Type", width: 10 },
                { key: "name", header: "Description" },
                { key: "category", header: "Category", width: 22 },
                { key: "party", header: "Merchant / Source", width: 24 },
                { key: "method", header: "Payment method", width: 18 },
                { key: "amount", header: "Amount (RM)", type: "money" },
                { key: "tax", header: "Tax relief", width: 16 },
                { key: "notes", header: "Notes", width: 34 },
              ],
              rows: rows.map((r) =>
                r.kind === "expense"
                  ? {
                      date: r.record.date,
                      type: "Expense",
                      name: r.record.name,
                      category: r.record.category,
                      party: r.record.merchant,
                      method: r.record.paymentMethod,
                      amount: -r.record.amount,
                      tax: r.record.taxDeductible ? (r.record.taxCategoryCode ?? "Tagged") : "",
                      notes: r.record.notes,
                    }
                  : { date: r.record.date, type: "Income", name: r.record.description, category: r.record.category, party: r.record.source, method: "", amount: r.record.amount, tax: "", notes: r.record.notes },
              ),
              totals: { name: "Net", amount: round2(totals.income - totals.expense) },
            },
          ],
        },
        format,
      );
      toast.success(`Exported ${rows.length} transaction${rows.length === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error("Export failed", errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  // Rows grouped under date headings (only when sorted by date).
  const visible = rows.slice(0, limit);
  const grouped = sort.startsWith("date");

  return (
    <div>
      <PageHeader
        title="Transactions"
        description="Every ringgit in and out. Record income and expenses, search and filter them, and see where your money goes."
        actions={
          <>
            <Button variant="secondary" icon={<ArrowDownLeft className="size-4" />} onClick={() => openForm({ kind: "income" })}>
              Add income
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: "expense" })}>
              Add expense
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented
          value={type}
          onChange={(t) => {
            setType(t);
            setCategory("");
            setLimit(PAGE);
          }}
          options={[
            { value: "expense", label: "Expenses" },
            { value: "income", label: "Income" },
            { value: "all", label: "All" },
          ]}
          label="Transaction type"
        />
        <div className="flex flex-1 flex-wrap items-center gap-2 lg:justify-end">
          <div className="relative min-w-[200px] flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <Input aria-label="Search transactions" placeholder="Search name, merchant, notes…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
            {query && (
              <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink">
                <X className="size-4" />
              </button>
            )}
          </div>
          <Select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="w-auto min-w-[150px]">
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
          <Button variant={showFilters || activeFilters ? "gold" : "secondary"} icon={<SlidersHorizontal className="size-4" />} onClick={() => setShowFilters((s) => !s)}>
            Filters{activeFilters ? ` · ${activeFilters}` : ""}
          </Button>
          <Button variant={showAnalysis ? "gold" : "secondary"} icon={<BarChart3 className="size-4" />} onClick={() => setShowAnalysis((s) => !s)} aria-pressed={showAnalysis}>
            Analysis
          </Button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {(showFilters || period === "custom") && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
            <Card className="mb-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {period === "custom" && (
                  <>
                    <Field label="From" htmlFor="tx-from">
                      <Input id="tx-from" type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} />
                    </Field>
                    <Field label="To" htmlFor="tx-to">
                      <Input id="tx-to" type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} />
                    </Field>
                  </>
                )}
                <Field label="Category" htmlFor="tx-category">
                  <Select id="tx-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">All categories</option>
                    {categoryOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
                {type !== "income" && (
                  <Field label="Payment method" htmlFor="tx-method">
                    <Select id="tx-method" value={method} onChange={(e) => setMethod(e.target.value)}>
                      <option value="">All methods</option>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label="Sort by" htmlFor="tx-sort">
                  <Select id="tx-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                    <option value="date_desc">Newest first</option>
                    <option value="date_asc">Oldest first</option>
                    <option value="amount_desc">Largest amount</option>
                    <option value="amount_asc">Smallest amount</option>
                  </Select>
                </Field>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {type !== "income" && (
                  <Toggle active={taxOnly} onClick={() => setTaxOnly((v) => !v)}>
                    <FileCheck2 className="size-3.5" /> Tax-deductible
                  </Toggle>
                )}
                <Toggle active={recurringOnly} onClick={() => setRecurringOnly((v) => !v)}>
                  <Repeat className="size-3.5" /> Recurring
                </Toggle>
                <Toggle active={noReceipt} onClick={() => setNoReceipt((v) => !v)}>
                  <ReceiptIcon className="size-3.5" /> No receipt attached
                </Toggle>
                {(activeFilters > 0 || query) && (
                  <button type="button" onClick={resetFilters} className="ml-1 text-[12.5px] font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline">
                    Clear all
                  </button>
                )}
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {type !== "expense" && (
          <Card className="!p-4">
            <p className="text-[12px] text-ink-2">Income</p>
            <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">
              <AnimatedMoney value={totals.income} />
            </p>
          </Card>
        )}
        {type !== "income" && (
          <Card className="!p-4">
            <p className="text-[12px] text-ink-2">Expenses</p>
            <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">
              <AnimatedMoney value={totals.expense} />
            </p>
          </Card>
        )}
        {type === "all" && (
          <Card className="!p-4">
            <p className="text-[12px] text-ink-2">Net</p>
            <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">
              <AnimatedMoney value={totals.income - totals.expense} />
            </p>
          </Card>
        )}
        <Card className="!p-4">
          <p className="text-[12px] text-ink-2">Transactions</p>
          <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">{totals.count.toLocaleString("en-MY")}</p>
        </Card>
        {type !== "all" && (
          <>
            <Card className="!p-4">
              <p className="text-[12px] text-ink-2">Average</p>
              <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">{totals.count ? formatRM((type === "income" ? totals.income : totals.expense) / totals.count) : "—"}</p>
            </Card>
            <Card className="!p-4">
              <p className="text-[12px] text-ink-2">Largest</p>
              <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">{totals.count ? formatRM(totals.largest) : "—"}</p>
            </Card>
          </>
        )}
      </div>

      {showAnalysis && type !== "income" && <ExpenseAnalysis range={range} category={category} onCategory={(c) => setCategory((cur) => (cur === c ? "" : c))} />}
      {showAnalysis && type === "income" && <IncomeAnalysis range={range} />}

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <p className="text-[13px] text-ink-2">
            {rows.length ? `${Math.min(limit, rows.length).toLocaleString("en-MY")} of ${rows.length.toLocaleString("en-MY")} shown` : "No transactions"}
            {range && <span className="text-ink-3"> · {formatDate(range.from, { year: true })} – {formatDate(range.to, { year: true })}</span>}
          </p>
          <div className="flex items-center gap-1.5">
            {(["csv", "xlsx", "pdf"] as ExportFormat[]).map((f) => (
              <Button key={f} size="sm" variant="ghost" disabled={!rows.length || exporting !== null} loading={exporting === f} icon={<Download className="size-3.5" />} onClick={() => runExport(f)}>
                {f === "xlsx" ? "Excel" : f.toUpperCase()}
              </Button>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={<ReceiptIcon className="size-6" />}
            title={activeFilters || query ? "Nothing matches these filters" : type === "income" ? "No income recorded for this period" : "No expenses recorded for this period"}
            description={activeFilters || query ? "Try a wider period or clear the filters." : "Use the buttons above or the quick-add button to record one in a few seconds."}
            action={
              activeFilters || query ? (
                <Button variant="secondary" onClick={resetFilters}>
                  Clear filters
                </Button>
              ) : (
                <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openForm({ kind: type === "income" ? "income" : "expense" })}>
                  Add {type === "income" ? "income" : "expense"}
                </Button>
              )
            }
          />
        ) : (
          <ul>
            {visible.map((r, i) => {
              const header = grouped && (i === 0 || visible[i - 1].record.date !== r.record.date);
              const e = r.kind === "expense" ? r.record : null;
              const inc = r.kind === "income" ? r.record : null;
              const sub = e ? [e.merchant, e.paymentMethod].filter(Boolean).join(" · ") : [inc!.source, inc!.recurring ? "Recurring" : "One-time"].filter(Boolean).join(" · ");
              return (
                <li key={`${r.kind}-${r.record.id}`}>
                  {header && (
                    <div className="sticky top-[60px] z-[1] border-b border-line bg-surface/90 px-5 py-1.5 text-[11.5px] font-medium uppercase tracking-wide text-ink-3 backdrop-blur">
                      {formatDate(r.record.date, { weekday: true, year: r.record.date.slice(0, 4) !== today.slice(0, 4) })}
                    </div>
                  )}
                  <div className="group flex items-center gap-3 border-b border-line/60 px-5 py-3 transition-colors hover:bg-glass">
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-xl",
                        r.kind === "income" ? "bg-emerald-soft text-emerald-bright" : "bg-glass-strong text-ink-2",
                      )}
                    >
                      {r.kind === "income" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                    </span>
                    <button type="button" onClick={() => openForm(r.kind === "expense" ? { kind: "expense", record: r.record } : { kind: "income", record: r.record })} className="min-w-0 flex-1 text-left">
                      <p className="truncate text-[13.5px] font-medium text-ink">{rowTitle(r)}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
                        <span className="text-ink-2">{r.record.category}</span>
                        {sub && <span className="truncate">· {sub}</span>}
                        {!grouped && <span>· {formatDate(r.record.date, { year: true })}</span>}
                        {(r.record.recurring || r.record.recurringParentId) && (
                          <Badge tone="info" icon={<Repeat className="size-3" />}>
                            {r.record.recurring ? "Recurring" : "Auto-posted"}
                          </Badge>
                        )}
                        {e?.taxDeductible && (
                          <Badge tone="gold" icon={<FileCheck2 className="size-3" />}>
                            {e.taxStatus === "confirmed" ? "Tax: confirmed" : e.taxStatus === "needs_verification" ? "Tax: verify" : "Tax: potential"}
                          </Badge>
                        )}
                        {receiptIds.has(r.record.id) && (
                          <Badge tone="emerald" icon={<Paperclip className="size-3" />}>
                            Receipt
                          </Badge>
                        )}
                        {r.record.isDemo && <Badge tone="warning">Demo</Badge>}
                      </div>
                    </button>
                    <span className={cn("tnum shrink-0 text-[14px] font-semibold", r.kind === "income" ? "text-emerald-bright" : "text-ink")}>
                      {r.kind === "income" ? "+" : "−"}
                      {formatRM(r.record.amount)}
                    </span>
                    <div className="flex shrink-0 items-center opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                      <IconButton
                        size="sm"
                        label="Attach receipt"
                        className="hidden sm:inline-flex"
                        onClick={() => openForm({ kind: "receipt", link: { type: r.kind, id: r.record.id, label: rowTitle(r) } })}
                      >
                        <Paperclip className="size-4" />
                      </IconButton>
                      <IconButton size="sm" label="Edit" onClick={() => openForm(r.kind === "expense" ? { kind: "expense", record: r.record } : { kind: "income", record: r.record })}>
                        <Pencil className="size-4" />
                      </IconButton>
                      <IconButton size="sm" label="Delete" onClick={() => remove(r)}>
                        <Trash2 className="size-4" />
                      </IconButton>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > limit && (
          <div className="flex justify-center p-4">
            <Button variant="secondary" onClick={() => setLimit((l) => l + PAGE * 2)}>
              Show more ({(rows.length - limit).toLocaleString("en-MY")} remaining)
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Donut, month-by-month comparison, category analysis with spending limits, and unusual spending. */
function ExpenseAnalysis({ range, category, onCategory }: { range: DateRange | null; category: string; onCategory: (c: string) => void }) {
  const { data, today } = useAppData().data!;
  const ym = ymOf(today);
  const effective = useMemo<DateRange>(() => {
    if (range) return range;
    const first = data.expenses.reduce((min, e) => (e.date < min ? e.date : min), today);
    return { from: first, to: monthEnd(ym) };
  }, [range, data.expenses, today, ym]);

  const breakdown = useMemo(() => categoryBreakdown(data.expenses, effective), [data.expenses, effective]);
  const previous = useMemo(() => (range ? categoryBreakdown(data.expenses, previousRange(range)) : []), [data.expenses, range]);
  const slices = topSlices(breakdown, 6);
  const endYM = ymOf(effective.to) > ym ? ym : ymOf(effective.to);
  const months = useMemo(() => {
    const list = [5, 4, 3, 2, 1, 0].map((i) => addMonthsYM(endYM, -i));
    return list.map((m) => {
      let total = 0;
      let cat = 0;
      for (const e of data.expenses) {
        if (ymOf(e.date) !== m) continue;
        total += e.amount;
        if (category && e.category === category) cat += e.amount;
      }
      return { label: monthShort(m), total: round2(total), selected: category ? round2(cat) : null };
    });
  }, [data.expenses, endYM, category]);
  const budgets = useMemo(() => new Map(budgetStatuses(data, ym).map((b) => [b.budget.category, b])), [data, ym]);
  const unusual = useMemo(() => unusualSpending(data.expenses, ym), [data.expenses, ym]);

  if (!data.expenses.length) return null;

  return (
    <div className="mb-4 grid gap-4 xl:grid-cols-12">
      <FadeIn className="xl:col-span-5">
        <Card className="h-full">
          <CardHeader title="Where your money goes" subtitle="Select a category to filter the list" />
          <DonutChart
            slices={slices.map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} transaction${s.count === 1 ? "" : "s"}` }))}
            totalLabel="Total spent"
            size={184}
            selected={category || null}
            onSelect={(label) => label !== "Other" && onCategory(label)}
            className="sm:flex-col 2xl:flex-row"
            empty="No expenses in this period"
          />
        </Card>
      </FadeIn>

      <FadeIn delay={0.05} className="xl:col-span-7">
        <Card className="h-full">
          <CardHeader title="Monthly expense comparison" subtitle={category ? `${category} against total recorded spending` : "Recorded expenses for the last six months"} />
          <TrendChart
            data={months}
            series={
              category
                ? [
                    { key: "total", label: "All expenses", color: "var(--series-other)", type: "bar" },
                    { key: "selected", label: category, color: "var(--series-2)", type: "bar" },
                  ]
                : [{ key: "total", label: "Expenses", color: "var(--series-2)", type: "bar" }]
            }
            height={232}
          />
        </Card>
      </FadeIn>

      <FadeIn delay={0.08} className="xl:col-span-8">
        <Card className="h-full">
          <CardHeader
            title="Category analysis"
            subtitle={range ? "Compared with the previous period of the same length · spending limits are this month's budgets" : "Spending limits are this month's budgets"}
            action={
              <Link href="/budgets" className="text-[12.5px] font-medium text-emerald-bright hover:underline">
                Set limits
              </Link>
            }
          />
          {breakdown.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-ink-3">No expenses in this period</p>
          ) : (
            <div className="scroll-thin -mx-2 max-h-[340px] overflow-auto">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-ink-3">
                    <th className="px-2 py-2 font-medium">Category</th>
                    <th className="px-2 py-2 text-right font-medium">Spent</th>
                    <th className="px-2 py-2 text-right font-medium">Share</th>
                    <th className="px-2 py-2 text-right font-medium">Change</th>
                    <th className="w-[32%] px-2 py-2 font-medium">Limit this month</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdown.map((c) => {
                    const before = previous.find((p) => p.category === c.category)?.amount ?? 0;
                    const change = range ? changePct(c.amount, before) : null;
                    const b = budgets.get(c.category);
                    return (
                      <tr key={c.category} className={cn("cursor-pointer border-t border-line/60 transition-colors hover:bg-glass", category === c.category && "bg-glass-strong")} onClick={() => onCategory(c.category)}>
                        <td className="px-2 py-2.5 text-ink">{c.category}</td>
                        <td className="tnum px-2 py-2.5 text-right font-medium text-ink">{formatRM(c.amount)}</td>
                        <td className="tnum px-2 py-2.5 text-right text-ink-2">{formatPct(c.share)}</td>
                        <td className="tnum px-2 py-2.5 text-right">
                          {change === null ? (
                            <span className="text-ink-3">{range && before === 0 ? "New" : "—"}</span>
                          ) : (
                            <span className={cn(Math.abs(change) < 1 ? "text-ink-2" : change > 0 ? "text-warning" : "text-good")}>
                              {change > 0 ? "+" : "−"}
                              {Math.abs(change).toFixed(0)}%
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5">
                          {b ? (
                            <div className="flex items-center gap-2">
                              <ProgressBar value={b.used} height={5} tone={b.level === "over" ? "critical" : b.level === "ok" ? "emerald" : "warning"} label={`${c.category} limit used`} />
                              <span className="tnum w-[92px] shrink-0 text-right text-[11.5px] text-ink-3">
                                {formatPct(Math.min(b.used, 999))} of {formatRM(b.budget.amount, { decimals: false })}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-ink-3">No limit set</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </FadeIn>

      <FadeIn delay={0.1} className="xl:col-span-4">
        <Card className="h-full">
          <CardHeader title="Unusual spending" subtitle={`${monthLabel(ym, true)} against your last six months`} />
          {unusual.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <Sparkles className="size-5 text-emerald-bright" />
              <p className="text-[13px] text-ink-2">Nothing out of the ordinary this month.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {unusual.slice(0, 5).map((u, i) => (
                <li key={`${u.kind}-${u.category}-${i}`}>
                  <button type="button" onClick={() => onCategory(u.category)} className="w-full rounded-2xl border border-line bg-glass p-3.5 text-left transition-colors hover:border-line-strong">
                    <p className="flex items-center gap-2 text-[13px] font-medium text-ink">
                      <AlertTriangle className="size-3.5 shrink-0 text-warning" />
                      <span className="truncate">{u.title}</span>
                    </p>
                    <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{u.detail}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </FadeIn>
    </div>
  );
}

/** Monthly and yearly income analysis. */
function IncomeAnalysis({ range }: { range: DateRange | null }) {
  const { data, today } = useAppData().data!;
  const ym = ymOf(today);
  const [mode, setMode] = useState<"monthly" | "yearly">("monthly");
  const effective = useMemo<DateRange>(() => {
    if (range) return range;
    const first = data.incomes.reduce((min, i) => (i.date < min ? i.date : min), today);
    return { from: first, to: monthEnd(ym) };
  }, [range, data.incomes, today, ym]);
  const slices = useMemo(() => topSlices(incomeBreakdown(data.incomes, effective), 6), [data.incomes, effective]);

  const monthly = useMemo(() => {
    const list = Array.from({ length: 12 }, (_, i) => addMonthsYM(ym, i - 11));
    return list.map((m) => {
      let total = 0;
      let recurring = 0;
      for (const i of data.incomes) {
        if (ymOf(i.date) !== m) continue;
        total += i.amount;
        if (i.recurring || i.recurringParentId) recurring += i.amount;
      }
      return { label: monthShort(m), recurring: round2(recurring), oneTime: round2(total - recurring) };
    });
  }, [data.incomes, ym]);

  const yearly = useMemo(() => {
    const map = new Map<string, { total: number; count: number; months: Set<string> }>();
    for (const i of data.incomes) {
      const y = i.date.slice(0, 4);
      const cur = map.get(y) ?? { total: 0, count: 0, months: new Set<string>() };
      cur.total += i.amount;
      cur.count += 1;
      cur.months.add(ymOf(i.date));
      map.set(y, cur);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([year, v]) => ({ label: year, total: round2(v.total), count: v.count, months: v.months.size }));
  }, [data.incomes]);

  if (!data.incomes.length) return null;

  return (
    <div className="mb-4 grid gap-4 xl:grid-cols-12">
      <FadeIn className="xl:col-span-5">
        <Card className="h-full">
          <CardHeader title="Income by source" subtitle="Share of each income category in the selected period" />
          <DonutChart
            slices={slices.map((s) => ({ label: s.category, value: s.amount, share: s.share, hint: `${s.count} payment${s.count === 1 ? "" : "s"}` }))}
            totalLabel="Total income"
            size={184}
            className="sm:flex-col 2xl:flex-row"
            empty="No income in this period"
          />
        </Card>
      </FadeIn>
      <FadeIn delay={0.05} className="xl:col-span-7">
        <Card className="h-full">
          <CardHeader
            title="Income analysis"
            subtitle={mode === "monthly" ? "Last twelve months, recurring and one-time income" : "Total recorded income by calendar year"}
            action={
              <Segmented
                size="sm"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "monthly", label: "Monthly" },
                  { value: "yearly", label: "Yearly" },
                ]}
                label="Income analysis period"
              />
            }
          />
          {mode === "monthly" ? (
            <TrendChart
              data={monthly}
              series={[
                { key: "recurring", label: "Recurring income", color: "var(--series-1)", type: "bar", stackId: "inc" },
                { key: "oneTime", label: "One-time income", color: "var(--series-3)", type: "bar", stackId: "inc" },
              ]}
              height={232}
            />
          ) : (
            <>
              <TrendChart data={yearly.map((y) => ({ label: y.label, total: y.total }))} series={[{ key: "total", label: "Income", color: "var(--series-1)", type: "bar" }]} height={170} />
              <table className="mt-4 w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-ink-3">
                    <th className="py-1.5 font-medium">Year</th>
                    <th className="py-1.5 text-right font-medium">Total</th>
                    <th className="py-1.5 text-right font-medium">Monthly average</th>
                    <th className="py-1.5 text-right font-medium">Payments</th>
                  </tr>
                </thead>
                <tbody>
                  {yearly.map((y) => (
                    <tr key={y.label} className="border-t border-line/60">
                      <td className="py-2 text-ink">{y.label}</td>
                      <td className="tnum py-2 text-right font-medium text-ink">{formatRM(y.total)}</td>
                      <td className="tnum py-2 text-right text-ink-2" title={`Across ${y.months} month(s) with income`}>
                        {formatRM(y.total / Math.max(1, y.months))}
                      </td>
                      <td className="tnum py-2 text-right text-ink-2">{y.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Card>
      </FadeIn>
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense>
      <TransactionsInner />
    </Suspense>
  );
}
