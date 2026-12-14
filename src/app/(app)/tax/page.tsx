"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BadgeCheck,
  CalendarPlus,
  Check,
  ChevronDown,
  CircleDashed,
  Download,
  FileCheck2,
  HelpCircle,
  Info,
  Link2,
  ListChecks,
  Paperclip,
  Pencil,
  Plus,
  ScanSearch,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Expense, TaxCategory, TaxRecord } from "@/db/schema";
import { errorMessage, request, useAppData, useRefresh, useRemove, useSave } from "@/lib/client/api";
import { exportDoc, type ExportFormat } from "@/lib/client/export";
import { useForms } from "@/components/forms/forms-context";
import { AnimatedMoney, FadeIn, ProgressBar } from "@/components/ui/motion";
import { Badge, Button, Card, CardHeader, EmptyState, Field, IconButton, Input, MoneyInput, Notice, PageHeader, Select, Switch, Textarea, cn, type Tone } from "@/components/ui/primitives";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { TAX_DISCLAIMER, TAX_STATUSES, type TaxStatus } from "@/lib/constants";
import { formatDate, yearOf } from "@/lib/finance/dates";
import { formatPct, formatRM } from "@/lib/finance/format";
import { receiptsForRecord, taxChecklist, taxYearSummary, type TaxCategorySummary } from "@/lib/finance/tax";
import { suggestTaxCategory } from "@/lib/finance/tax-suggest";

const statusMeta: Record<TaxStatus, { label: string; tone: Tone; icon: typeof Check }> = {
  confirmed: { label: "Confirmed eligible", tone: "good", icon: BadgeCheck },
  potential: { label: "Potentially eligible", tone: "gold", icon: CircleDashed },
  needs_verification: { label: "Needs verification", tone: "warning", icon: HelpCircle },
};

type Suggestion = { expense: Expense; code: string; reason: string; source: "rules" | "ai"; confidence?: "high" | "medium" | "low" };

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

export default function TaxManagerPage() {
  const app = useAppData().data!;
  const { data, today } = app;
  const { openForm } = useForms();
  const toast = useToast();
  const confirm = useConfirm();
  const refresh = useRefresh();
  const saveRecord = useSave("tax-records");
  const removeRecord = useRemove("tax-records");
  const saveExpense = useSave("expenses");

  const years = useMemo(() => [...new Set(data.taxCategories.map((c) => c.year))].sort((a, b) => b - a), [data.taxCategories]);
  const preferred = years.includes(data.settings.taxYear) ? data.settings.taxYear : years.includes(yearOf(today)) ? yearOf(today) : (years[0] ?? yearOf(today));
  const [year, setYearState] = useState(preferred);
  const [open, setOpen] = useState<string | null>(null);
  const [recordModal, setRecordModal] = useState<{ record?: TaxRecord; categoryCode?: string } | null>(null);
  const [categoryModal, setCategoryModal] = useState<{ category?: TaxCategory } | null>(null);
  const [manage, setManage] = useState(false);
  const [yearModal, setYearModal] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [aiSuggestions, setAiSuggestions] = useState<{ year: number; items: Suggestion[]; examined: number } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [checklistBusy, setChecklistBusy] = useState(false);

  const summary = useMemo(() => taxYearSummary(year, data.taxCategories, data.taxRecords, data.receipts), [year, data.taxCategories, data.taxRecords, data.receipts]);
  const allYearCategories = useMemo(() => data.taxCategories.filter((c) => c.year === year).sort((a, b) => a.sortOrder - b.sortOrder), [data.taxCategories, year]);
  const expenseCategories = summary.categories.filter((c) => !c.category.automatic);
  const automatic = summary.categories.filter((c) => c.category.automatic);
  const manualDone = data.settings.taxChecklist?.[String(year)] ?? [];
  const checklist = useMemo(() => taxChecklist(summary).map((i) => (i.auto ? i : { ...i, done: manualDone.includes(i.id) })), [summary, manualDone]);
  const checklistDone = checklist.filter((i) => i.done).length;

  const ruleSuggestions = useMemo<Suggestion[]>(() => {
    const codes = expenseCategories.map((c) => c.category.code);
    const out: Suggestion[] = [];
    for (const e of data.expenses) {
      if (yearOf(e.date) !== year || e.taxDeductible) continue;
      const s = suggestTaxCategory(e, codes);
      if (s) out.push({ expense: e, code: s.code, reason: s.reason, source: "rules" });
    }
    return out;
  }, [data.expenses, year, expenseCategories]);
  const suggestions = useMemo(() => {
    const ai = aiSuggestions?.year === year ? aiSuggestions.items.filter((s) => !s.expense.taxDeductible) : [];
    const seen = new Set(ai.map((s) => s.expense.id));
    return [...ai, ...ruleSuggestions.filter((s) => !seen.has(s.expense.id))].filter((s) => !dismissed.has(s.expense.id));
  }, [aiSuggestions, ruleSuggestions, dismissed, year]);
  // Suggestions refer to live expense rows so a tagged expense drops out after refresh.
  const liveSuggestions = suggestions.filter((s) => data.expenses.some((e) => e.id === s.expense.id && !e.taxDeductible));

  const categoryName = (code: string) => allYearCategories.find((c) => c.code === code)?.name ?? code;

  async function setYear(next: number) {
    setYearState(next);
    setOpen(null);
    try {
      await request("/api/settings", { method: "PATCH", body: { settings: { taxYear: next } } });
      refresh();
    } catch {
      /* the selection still applies on this screen */
    }
  }

  async function setStatus(record: TaxRecord, status: TaxStatus) {
    try {
      await saveRecord.mutateAsync({ id: record.id, values: { status } });
    } catch (err) {
      toast.error("Could not update the status", errorMessage(err));
    }
  }

  async function deleteRecord(record: TaxRecord) {
    const ok = await confirm({
      title: "Delete this tax record?",
      body: record.expenseId
        ? `"${record.description}" will be removed from your tax records. The linked expense stays, but will no longer be tagged as tax-deductible.`
        : `"${record.description}" (${formatRM(record.amount)}) will be removed permanently.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await removeRecord.mutateAsync(record.id);
      toast.success("Tax record deleted");
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    }
  }

  async function acceptSuggestion(s: Suggestion) {
    try {
      await saveExpense.mutateAsync({ id: s.expense.id, values: { taxDeductible: true, taxCategoryCode: s.code, taxStatus: "potential" } });
      toast.success("Tagged as potentially eligible", `${s.expense.name} → ${categoryName(s.code)}`);
    } catch (err) {
      toast.error("Could not tag the expense", errorMessage(err));
    }
  }

  async function runAiScan() {
    setAiBusy(true);
    try {
      const res = await request<{ suggestions: { expenseId: string; categoryCode: string; confidence: "high" | "medium" | "low"; reason: string }[]; examined: number }>(
        "/api/ai/tax-suggest",
        { body: { year } },
      );
      const items: Suggestion[] = [];
      for (const s of res.suggestions) {
        const expense = data.expenses.find((e) => e.id === s.expenseId);
        if (expense) items.push({ expense, code: s.categoryCode, reason: s.reason, source: "ai", confidence: s.confidence });
      }
      setAiSuggestions({ year, items, examined: res.examined });
      setDismissed(new Set());
      toast.info(
        items.length ? `AI found ${items.length} possible relief${items.length === 1 ? "" : "s"}` : "AI found no further possible reliefs",
        `${res.examined} untagged expense${res.examined === 1 ? "" : "s"} examined for YA ${year}.`,
      );
    } catch (err) {
      toast.error("AI scan failed", errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function toggleChecklist(id: string) {
    const next = manualDone.includes(id) ? manualDone.filter((x) => x !== id) : [...manualDone, id];
    setChecklistBusy(true);
    try {
      await request("/api/settings", { method: "PATCH", body: { settings: { taxChecklist: { ...(data.settings.taxChecklist ?? {}), [String(year)]: next } } } });
      await refresh();
    } catch (err) {
      toast.error("Could not save the checklist", errorMessage(err));
    } finally {
      setChecklistBusy(false);
    }
  }

  async function runExport(format: ExportFormat) {
    setExporting(format);
    try {
      await exportDoc(
        {
          filename: `tax-relief-summary-YA${year}`,
          title: `Tax relief summary — Year of Assessment ${year}`,
          subtitle: `Prepared for ${app.user.name}`,
          meta: [
            ["Year of assessment", String(year)],
            ["Total recorded", formatRM(summary.totalSpent)],
            ["Counted towards relief (after limits)", formatRM(summary.totalEligible)],
            ["Confirmed eligible", formatRM(summary.totalConfirmed)],
            ["Potentially eligible", formatRM(summary.totalPotential)],
            ["Needs verification", formatRM(summary.totalNeedsVerification)],
          ],
          notes: [
            TAX_DISCLAIMER,
            summary.unverifiedLimits > 0
              ? `${summary.unverifiedLimits} relief limit(s) in this summary have not been marked as verified against official LHDN guidance.`
              : "All relief limits in this summary were marked as verified by the user.",
            "\"Counted towards relief\" caps each category at its configured limit. Statuses are the user's own classification and are not a ruling on eligibility.",
          ],
          sections: [
            {
              title: "Relief summary",
              columns: [
                { key: "category", header: "Relief category", width: 44 },
                { key: "limit", header: "Limit (RM)", type: "money" },
                { key: "spent", header: "Recorded (RM)", type: "money" },
                { key: "eligible", header: "Counted (RM)", type: "money" },
                { key: "remaining", header: "Remaining (RM)", type: "money" },
                { key: "used", header: "Utilised", type: "percent", width: 11 },
                { key: "confirmed", header: "Confirmed (RM)", type: "money" },
                { key: "potential", header: "Potential (RM)", type: "money" },
                { key: "verify", header: "To verify (RM)", type: "money" },
                { key: "receipts", header: "Receipts", type: "number", width: 10 },
                { key: "limitStatus", header: "Limit status", width: 16 },
              ],
              rows: summary.categories.map((c) => ({
                category: c.category.name,
                limit: c.category.limitAmount,
                spent: c.totalSpent,
                eligible: c.eligible,
                remaining: c.remaining,
                used: c.utilised,
                confirmed: c.confirmed,
                potential: c.potential,
                verify: c.needsVerification,
                receipts: c.receiptCount,
                limitStatus: c.category.automatic ? "Automatic relief" : c.category.verified ? "Verified" : "Not verified",
              })),
              totals: {
                category: "Total",
                spent: summary.totalSpent,
                eligible: summary.totalEligible,
                confirmed: summary.totalConfirmed,
                potential: summary.totalPotential,
                verify: summary.totalNeedsVerification,
              },
            },
            {
              title: "Tax-related records",
              columns: [
                { key: "date", header: "Date", type: "date" },
                { key: "category", header: "Relief category", width: 36 },
                { key: "description", header: "Description", width: 36 },
                { key: "amount", header: "Amount (RM)", type: "money" },
                { key: "status", header: "Status", width: 22 },
                { key: "receipts", header: "Receipts", type: "number", width: 10 },
                { key: "notes", header: "Notes", width: 36 },
              ],
              rows: summary.categories.flatMap((c) =>
                c.records.map((r) => ({
                  date: r.date,
                  category: c.category.name,
                  description: r.description,
                  amount: r.amount,
                  status: statusMeta[r.status as TaxStatus]?.label ?? r.status,
                  receipts: receiptsForRecord(r, data.receipts).length,
                  notes: r.notes,
                })),
              ),
            },
            {
              title: "Unused relief categories",
              description: "Categories with a limit and nothing recorded for this year of assessment.",
              columns: [
                { key: "category", header: "Relief category", width: 44 },
                { key: "limit", header: "Limit (RM)", type: "money" },
                { key: "description", header: "What it covers", width: 70 },
              ],
              rows: summary.unused.map((c) => ({ category: c.category.name, limit: c.category.limitAmount, description: c.category.description })),
            },
            {
              title: "Preparation checklist",
              columns: [
                { key: "done", header: "Done", width: 8 },
                { key: "item", header: "Item", width: 50 },
                { key: "detail", header: "Detail", width: 70 },
              ],
              rows: checklist.map((i) => ({ done: i.done ? "Yes" : "No", item: i.label, detail: i.detail })),
            },
          ],
        },
        format,
      );
      toast.success("Tax summary exported");
    } catch (err) {
      toast.error("Export failed", errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  if (!years.length) {
    return (
      <div>
        <PageHeader title="Tax Manager" description="Organise expenses that may qualify for Malaysian individual income tax relief." />
        <Card>
          <EmptyState
            icon={<FileCheck2 className="size-6" />}
            title="No assessment year set up"
            description="Add a year of assessment to load its relief categories."
            action={
              <Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setYearModal(true)}>
                Add assessment year
              </Button>
            }
          />
        </Card>
        <AddYearModal open={yearModal} onClose={() => setYearModal(false)} years={years} onAdded={setYearState} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Tax Manager"
        description="Organise expenses that may qualify for individual income tax relief under LHDN rules, track each relief limit and prepare for filing."
        actions={
          <>
            <Select aria-label="Year of assessment" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-auto min-w-[190px]">
              {years.map((y) => (
                <option key={y} value={y}>
                  Assessment Year {y}
                </option>
              ))}
            </Select>
            <IconButton label="Add assessment year" onClick={() => setYearModal(true)} className="border border-line bg-glass">
              <CalendarPlus className="size-[18px]" />
            </IconButton>
            <Button variant="secondary" icon={<Settings2 className="size-4" />} onClick={() => setManage(true)}>
              Categories &amp; limits
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setRecordModal({})}>
              Add record
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        <Notice tone="gold" icon={<ShieldAlert className="size-[18px]" />} title="Important">
          {TAX_DISCLAIMER}
        </Notice>
        {summary.unverifiedLimits > 0 && (
          <Notice
            tone="warning"
            icon={<AlertTriangle className="size-[18px]" />}
            title={`${summary.unverifiedLimits} relief limit${summary.unverifiedLimits === 1 ? " has" : "s have"} not been verified for YA ${year}`}
            action={
              <Button size="sm" variant="secondary" onClick={() => setManage(true)}>
                Review limits
              </Button>
            }
          >
            The starting limits were prepared from published LHDN and Budget information and may be out of date or, for future years, not yet gazetted.
            Check each one against the official LHDN guidance, correct it if needed and mark it as verified.
          </Notice>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: "Total recorded", value: summary.totalSpent, hint: "All tax-related expenses" },
          { label: "Counted towards relief", value: summary.totalEligible, hint: "After each category limit" },
          { label: "Confirmed eligible", value: summary.totalConfirmed, hint: "Marked confirmed by you" },
          { label: "Potentially eligible", value: summary.totalPotential, hint: "Still to be reviewed" },
          { label: "Needs verification", value: summary.totalNeedsVerification, hint: "Check rules or documents" },
        ].map((s, i) => (
          <FadeIn key={s.label} delay={i * 0.04}>
            <Card className="h-full !p-4">
              <p className="text-[12px] text-ink-2">{s.label}</p>
              <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">
                <AnimatedMoney value={s.value} decimals={false} />
              </p>
              <p className="mt-0.5 text-[11.5px] text-ink-3">{s.hint}</p>
            </Card>
          </FadeIn>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="flex flex-col gap-4 xl:col-span-8">
          <Card padded={false}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Relief categories · YA {year}</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-2">Recorded spending against each relief limit. Select a category to see its records and receipts.</p>
              </div>
              <div className="flex items-center gap-1.5">
                {(["pdf", "xlsx", "csv"] as ExportFormat[]).map((f) => (
                  <Button key={f} size="sm" variant="secondary" loading={exporting === f} disabled={exporting !== null} icon={<Download className="size-3.5" />} onClick={() => runExport(f)}>
                    {f === "xlsx" ? "Excel" : f.toUpperCase()}
                  </Button>
                ))}
              </div>
            </div>
            <ul>
              {expenseCategories.map((c) => (
                <CategoryRow
                  key={c.category.id}
                  summary={c}
                  expanded={open === c.category.code}
                  onToggle={() => setOpen((cur) => (cur === c.category.code ? null : c.category.code))}
                  onAdd={() => setRecordModal({ categoryCode: c.category.code })}
                  onEditCategory={() => setCategoryModal({ category: c.category })}
                  onEditRecord={(r) => {
                    const expense = r.expenseId ? data.expenses.find((e) => e.id === r.expenseId) : null;
                    if (expense) openForm({ kind: "expense", record: expense });
                    else setRecordModal({ record: r });
                  }}
                  onDeleteRecord={deleteRecord}
                  onStatus={setStatus}
                  onAttach={(r) =>
                    openForm({
                      kind: "receipt",
                      link: r.expenseId ? { type: "expense", id: r.expenseId, label: r.description } : { type: "tax", id: r.id, label: r.description },
                    })
                  }
                />
              ))}
            </ul>
          </Card>

          {automatic.length > 0 && (
            <Card>
              <CardHeader title="Automatic and personal reliefs" subtitle="Granted by circumstance rather than by receipts. Shown for completeness — claim only those that apply to you." />
              <ul className="grid gap-2 sm:grid-cols-2">
                {automatic.map((c) => (
                  <li key={c.category.id} className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-glass p-3.5">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-ink">{c.category.name}</p>
                      <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-ink-3">{c.category.description}</p>
                      {!c.category.verified && (
                        <Badge tone="warning" className="mt-1.5">
                          Limit not verified
                        </Badge>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tnum text-[13.5px] font-semibold text-ink">{c.category.limitAmount === null ? "Varies" : formatRM(c.category.limitAmount, { decimals: false })}</p>
                      <button type="button" onClick={() => setCategoryModal({ category: c.category })} className="mt-1 text-[11.5px] text-ink-3 underline-offset-2 hover:text-ink hover:underline">
                        Edit
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4 xl:col-span-4">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="size-4 text-gold" /> Possible reliefs
                </span>
              }
              subtitle="Untagged expenses that might qualify. Suggestions only — you decide."
            />
            {liveSuggestions.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-ink-3">
                No suggestions for YA {year} right now.
              </p>
            ) : (
              <ul className="scroll-thin -mr-2 flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-2">
                <AnimatePresence initial={false}>
                  {liveSuggestions.slice(0, 30).map((s) => (
                    <motion.li key={s.expense.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className="rounded-2xl border border-line bg-glass p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-ink">{s.expense.name}</p>
                          <p className="text-[12px] text-ink-3">
                            {formatDate(s.expense.date)} · {formatRM(s.expense.amount)}
                          </p>
                        </div>
                        <Badge tone={s.source === "ai" ? "gold" : "neutral"}>{s.source === "ai" ? `AI · ${s.confidence}` : "Rule match"}</Badge>
                      </div>
                      <p className="mt-2 text-[12.5px] text-ink">
                        <span className="text-ink-3">Possible relief:</span> {categoryName(s.code)}
                      </p>
                      <p className="mt-0.5 text-[12px] leading-snug text-ink-2">{s.reason}</p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <Button size="sm" variant="gold" icon={<Check className="size-3.5" />} onClick={() => acceptSuggestion(s)} disabled={saveExpense.isPending}>
                          Tag as potential
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDismissed((d) => new Set(d).add(s.expense.id))}>
                          Dismiss
                        </Button>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
            <div className="mt-4 border-t border-line pt-4">
              {app.integrations.ai.configured ? (
                <Button variant="secondary" className="w-full" loading={aiBusy} icon={<ScanSearch className="size-4" />} onClick={runAiScan}>
                  {aiBusy ? "Reviewing your expenses…" : "Review untagged expenses with AI"}
                </Button>
              ) : (
                <p className="text-[12px] leading-relaxed text-ink-3">
                  These matches come from simple keyword rules.{" "}
                  <Link href="/settings#ai" className="font-medium text-emerald-bright hover:underline">
                    Add an AI key
                  </Link>{" "}
                  to have the AI advisor review every untagged expense.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Unused relief categories" subtitle={`Reliefs with nothing recorded for YA ${year}`} />
            {summary.unused.length === 0 ? (
              <p className="text-[13px] text-ink-2">Every expense-based relief has at least one record.</p>
            ) : (
              <ul className="flex flex-col">
                {summary.unused.map((c) => (
                  <li key={c.category.id} className="flex items-center justify-between gap-3 border-b border-line/60 py-2.5 last:border-0">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-ink">{c.category.name}</p>
                      <p className="text-[11.5px] text-ink-3">Up to {formatRM(c.category.limitAmount, { decimals: false })}{c.category.verified ? "" : " · limit not verified"}</p>
                    </div>
                    <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setRecordModal({ categoryCode: c.category.code })}>
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <ListChecks className="size-4 text-emerald-bright" /> Tax preparation checklist
                </span>
              }
              subtitle={`${checklistDone} of ${checklist.length} done`}
            />
            <ProgressBar value={(checklistDone / checklist.length) * 100} height={6} label="Checklist progress" className="mb-4" />
            <ul className="flex flex-col gap-1">
              {checklist.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={item.auto || checklistBusy}
                    onClick={() => toggleChecklist(item.id)}
                    className={cn("flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left transition-colors", !item.auto && "hover:bg-glass")}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-md border",
                        item.done ? "border-emerald bg-emerald text-on-accent" : "border-line-strong",
                      )}
                    >
                      {item.done && <Check className="size-3" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0">
                      <span className={cn("block text-[13px]", item.done ? "text-ink-2" : "text-ink")}>
                        {item.label}
                        {item.auto && <span className="ml-1.5 text-[11px] text-ink-3">· tracked automatically</span>}
                      </span>
                      <span className="mt-0.5 block text-[12px] leading-snug text-ink-3">{item.detail}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <RecordModal
        key={`rec-${recordModal?.record?.id ?? recordModal?.categoryCode ?? "new"}-${recordModal ? 1 : 0}`}
        open={recordModal !== null}
        onClose={() => setRecordModal(null)}
        record={recordModal?.record}
        categoryCode={recordModal?.categoryCode}
        year={year}
        today={today}
        categories={allYearCategories.filter((c) => c.active && !c.automatic)}
      />
      <CategoryModal
        key={`cat-${categoryModal?.category?.id ?? "new"}-${categoryModal ? 1 : 0}`}
        open={categoryModal !== null}
        onClose={() => setCategoryModal(null)}
        category={categoryModal?.category}
        year={year}
        existingCodes={allYearCategories.map((c) => c.code)}
      />
      <ManageModal
        open={manage}
        onClose={() => setManage(false)}
        year={year}
        categories={allYearCategories}
        onEdit={(category) => setCategoryModal({ category })}
        onAdd={() => setCategoryModal({})}
      />
      <AddYearModal open={yearModal} onClose={() => setYearModal(false)} years={years} onAdded={(y) => setYear(y)} />
    </div>
  );
}

function CategoryRow({
  summary: c,
  expanded,
  onToggle,
  onAdd,
  onEditCategory,
  onEditRecord,
  onDeleteRecord,
  onStatus,
  onAttach,
}: {
  summary: TaxCategorySummary;
  expanded: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onEditCategory: () => void;
  onEditRecord: (r: TaxRecord) => void;
  onDeleteRecord: (r: TaxRecord) => void;
  onStatus: (r: TaxRecord, s: TaxStatus) => void;
  onAttach: (r: TaxRecord) => void;
}) {
  const { data } = useAppData().data!;
  const limit = c.category.limitAmount;
  const full = c.utilised !== null && c.utilised >= 100;
  return (
    <li className="border-b border-line/60 last:border-0">
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full flex-col gap-3 px-5 py-4 text-left transition-colors hover:bg-glass">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-ink">
              {c.category.name}
              {!c.category.verified && <Badge tone="warning">Limit not verified</Badge>}
              {c.overLimit > 0 && <Badge tone="info">Limit reached</Badge>}
            </p>
            <p className="mt-0.5 line-clamp-1 text-[12px] text-ink-3">{c.category.description}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="text-right">
              <p className="tnum text-[14px] font-semibold text-ink">{formatRM(c.totalSpent, { decimals: false })}</p>
              <p className="tnum text-[11.5px] text-ink-3">{limit === null ? "No fixed limit" : `of ${formatRM(limit, { decimals: false })}`}</p>
            </div>
            <ChevronDown className={cn("size-4 text-ink-3 transition-transform", expanded && "rotate-180")} />
          </div>
        </div>
        {limit !== null && (
          <div>
            <ProgressBar value={c.utilised ?? 0} tone={full ? "gold" : "emerald"} height={7} label={`${c.category.name} relief utilised`} />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11.5px] text-ink-3">
              <span>
                <span className="tnum font-medium text-ink-2">{formatPct(c.utilised ?? 0)}</span> utilised · eligible amount{" "}
                <span className="tnum font-medium text-ink-2">{formatRM(c.eligible, { decimals: false })}</span>
              </span>
              <span>
                Remaining allowance <span className="tnum font-medium text-ink-2">{formatRM(c.remaining ?? 0, { decimals: false })}</span>
                {c.overLimit > 0 && <> · {formatRM(c.overLimit, { decimals: false })} above the limit</>}
              </span>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {c.confirmed > 0 && <Badge tone="good">Confirmed {formatRM(c.confirmed, { decimals: false })}</Badge>}
          {c.potential > 0 && <Badge tone="gold">Potential {formatRM(c.potential, { decimals: false })}</Badge>}
          {c.needsVerification > 0 && <Badge tone="warning">To verify {formatRM(c.needsVerification, { decimals: false })}</Badge>}
          {c.records.length > 0 && (
            <Badge tone={c.missingReceipts ? "warning" : "emerald"} icon={<Paperclip className="size-3" />}>
              {c.receiptCount} receipt{c.receiptCount === 1 ? "" : "s"}
              {c.missingReceipts ? ` · ${c.missingReceipts} missing` : ""}
            </Badge>
          )}
          {c.records.length === 0 && <span className="text-[11.5px] text-ink-3">Nothing recorded yet</span>}
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
            <div className="border-t border-line/60 bg-glass px-5 py-4">
              {c.category.description && <p className="mb-2 text-[12.5px] leading-relaxed text-ink-2">{c.category.description}</p>}
              {c.category.sourceNote && (
                <p className="mb-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-ink-3">
                  <Info className="mt-0.5 size-3 shrink-0" /> {c.category.sourceNote}
                </p>
              )}
              {c.records.length === 0 ? (
                <p className="py-2 text-[13px] text-ink-3">No records in this category for the year.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {c.records.map((r) => {
                    const receipts = receiptsForRecord(r, data.receipts);
                    const meta = statusMeta[r.status as TaxStatus] ?? statusMeta.potential;
                    const Icon = meta.icon;
                    return (
                      <li key={r.id} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface/60 p-3 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-ink">{r.description}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
                            <span>{formatDate(r.date, { year: true })}</span>
                            {r.expenseId && (
                              <Badge tone="neutral" icon={<Link2 className="size-3" />}>
                                From expense
                              </Badge>
                            )}
                            {receipts.length ? (
                              <Link href="/receipts" className="inline-flex">
                                <Badge tone="emerald" icon={<Paperclip className="size-3" />}>
                                  {receipts.length} receipt{receipts.length === 1 ? "" : "s"}
                                </Badge>
                              </Link>
                            ) : (
                              <Badge tone="warning" icon={<AlertTriangle className="size-3" />}>
                                No receipt
                              </Badge>
                            )}
                          </div>
                        </div>
                        <span className="tnum shrink-0 text-[13.5px] font-semibold text-ink">{formatRM(r.amount)}</span>
                        <div className="flex shrink-0 items-center gap-1">
                          <div className="relative">
                            <Icon className={cn("pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2", meta.tone === "good" ? "text-good" : meta.tone === "gold" ? "text-gold" : "text-warning")} />
                            <select
                              aria-label="Eligibility status"
                              value={r.status}
                              onChange={(e) => onStatus(r, e.target.value as TaxStatus)}
                              className="h-8 rounded-lg border border-line bg-glass pl-8 pr-2 text-[12px] text-ink focus:border-emerald focus:outline-none"
                            >
                              {TAX_STATUSES.map((s) => (
                                <option key={s.value} value={s.value}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <IconButton size="sm" label="Attach receipt" onClick={() => onAttach(r)}>
                            <Paperclip className="size-4" />
                          </IconButton>
                          <IconButton size="sm" label="Edit" onClick={() => onEditRecord(r)}>
                            <Pencil className="size-4" />
                          </IconButton>
                          <IconButton size="sm" label="Delete" onClick={() => onDeleteRecord(r)}>
                            <Trash2 className="size-4" />
                          </IconButton>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={onAdd}>
                  Add record
                </Button>
                <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={onEditCategory}>
                  Edit category &amp; limit
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

function RecordModal({
  open,
  onClose,
  record,
  categoryCode,
  year,
  today,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  record?: TaxRecord;
  categoryCode?: string;
  year: number;
  today: string;
  categories: TaxCategory[];
}) {
  const save = useSave("tax-records");
  const toast = useToast();
  const defaultDate = yearOf(today) === year ? today : yearOf(today) > year ? `${year}-12-31` : `${year}-01-01`;
  const [code, setCode] = useState(record?.categoryCode ?? categoryCode ?? categories[0]?.code ?? "");
  const [description, setDescription] = useState(record?.description ?? "");
  const [amount, setAmount] = useState(record ? String(record.amount) : "");
  const [date, setDate] = useState(record?.date ?? defaultDate);
  const [status, setStatus] = useState<TaxStatus>((record?.status as TaxStatus) ?? "potential");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [error, setError] = useState("");
  const selected = categories.find((c) => c.code === code);

  async function submit() {
    const value = Number(amount);
    if (!code) return setError("Choose a relief category.");
    if (!description.trim()) return setError("Enter a description.");
    if (!Number.isFinite(value) || value <= 0) return setError("Enter an amount greater than zero.");
    if (yearOf(date) !== year) return setError(`The date must fall in ${year} — this record is for Assessment Year ${year}.`);
    setError("");
    try {
      await save.mutateAsync({ id: record?.id, values: { year, categoryCode: code, description: description.trim(), amount: value, date, status, notes } });
      toast.success(record ? "Tax record updated" : "Tax record added");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={record ? "Edit tax record" : "Add tax record"}
      description={`Assessment Year ${year}. For everyday spending, tag the expense itself as tax-deductible instead — it will appear here automatically.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {record ? "Save changes" : "Add record"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Relief category" className="sm:col-span-2" htmlFor="tr-cat" hint={selected ? `${selected.limitAmount === null ? "No fixed limit" : `Limit ${formatRM(selected.limitAmount, { decimals: false })}`}${selected.verified ? "" : " · not verified"}` : undefined}>
          <Select id="tr-cat" value={code} onChange={(e) => setCode(e.target.value)}>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" className="sm:col-span-2" htmlFor="tr-desc">
          <Input id="tr-desc" data-autofocus value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. PRS contribution — December" maxLength={200} />
        </Field>
        <Field label="Amount" htmlFor="tr-amount">
          <MoneyInput id="tr-amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Date" htmlFor="tr-date">
          <Input id="tr-date" type="date" value={date} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Eligibility status" className="sm:col-span-2" htmlFor="tr-status" hint="Your own classification. Mark as confirmed only after checking the LHDN rules and your documents.">
          <Select id="tr-status" value={status} onChange={(e) => setStatus(e.target.value as TaxStatus)}>
            {TAX_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notes" optional className="sm:col-span-2" htmlFor="tr-notes">
          <Textarea id="tr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
        </Field>
      </div>
      {error && <p className="mt-3 text-[13px] text-critical">{error}</p>}
    </Modal>
  );
}

function CategoryModal({ open, onClose, category, year, existingCodes }: { open: boolean; onClose: () => void; category?: TaxCategory; year: number; existingCodes: string[] }) {
  const save = useSave("tax-categories");
  const remove = useRemove("tax-categories");
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [hasLimit, setHasLimit] = useState(category ? category.limitAmount !== null : true);
  const [limit, setLimit] = useState(category?.limitAmount != null ? String(category.limitAmount) : "");
  const [automatic, setAutomatic] = useState(category?.automatic ?? false);
  const [verified, setVerified] = useState(category?.verified ?? false);
  const [active, setActive] = useState(category?.active ?? true);
  const [sourceNote, setSourceNote] = useState(category?.sourceNote ?? "");
  const [error, setError] = useState("");

  async function submit() {
    if (!name.trim()) return setError("Enter a category name.");
    const value = hasLimit ? Number(limit) : null;
    if (hasLimit && (!Number.isFinite(value) || (value as number) < 0)) return setError("Enter the relief limit, or switch the limit off.");
    const values: Record<string, unknown> = { name: name.trim(), description, limitAmount: value, automatic, verified, active, sourceNote };
    if (!category) {
      let code = slug(name) || "custom";
      let n = 2;
      while (existingCodes.includes(code)) code = `${slug(name) || "custom"}_${n++}`;
      values.year = year;
      values.code = code;
      values.sortOrder = 900;
    }
    setError("");
    try {
      await save.mutateAsync({ id: category?.id, values });
      toast.success(category ? "Category updated" : "Category added");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function del() {
    if (!category) return;
    const ok = await confirm({ title: `Delete "${category.name}"?`, body: `This removes the category from Assessment Year ${year}. Categories with records cannot be deleted — deactivate them instead.`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await remove.mutateAsync(category.id);
      toast.success("Category deleted");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={category ? "Edit relief category" : "Add relief category"}
      description={`Assessment Year ${year}. Limits are yours to maintain — check them against the official LHDN guidance for this year.`}
      footer={
        <>
          {category && (
            <Button variant="danger" className="mr-auto" loading={remove.isPending} icon={<Trash2 className="size-4" />} onClick={del}>
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Category name" htmlFor="tc-name">
          <Input id="tc-name" data-autofocus value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
        </Field>
        <Field label="What it covers" optional htmlFor="tc-desc">
          <Textarea id="tc-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} />
        </Field>
        <Switch checked={hasLimit} onChange={setHasLimit} label="Has a relief limit" description="Switch off for reliefs without a fixed ringgit cap." />
        {hasLimit && (
          <Field label={`Relief limit for YA ${year}`} htmlFor="tc-limit">
            <MoneyInput id="tc-limit" value={limit} onChange={(e) => setLimit(e.target.value)} />
          </Field>
        )}
        <Switch checked={verified} onChange={setVerified} label="Limit verified against LHDN" description="Tick once you have checked this figure against the official guidance for this year of assessment." />
        <Switch checked={automatic} onChange={setAutomatic} label="Automatic relief" description="Granted by circumstance (for example the individual relief) rather than by recorded expenses." />
        <Switch checked={active} onChange={setActive} label="Active" description="Inactive categories are hidden from the summary but keep their records." />
        <Field label="Source or note" optional htmlFor="tc-source" hint="Where the limit came from, e.g. the LHDN page or Budget speech you checked.">
          <Textarea id="tc-source" value={sourceNote} onChange={(e) => setSourceNote(e.target.value)} rows={2} maxLength={1000} />
        </Field>
      </div>
      {error && <p className="mt-3 text-[13px] text-critical">{error}</p>}
    </Modal>
  );
}

function ManageModal({
  open,
  onClose,
  year,
  categories,
  onEdit,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  year: number;
  categories: TaxCategory[];
  onEdit: (c: TaxCategory) => void;
  onAdd: () => void;
}) {
  const save = useSave("tax-categories");
  const toast = useToast();
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Relief categories and limits · YA ${year}`}
      description="Every category and limit is editable per assessment year. Nothing here is fixed in the application."
      footer={
        <>
          <Button variant="secondary" className="mr-auto" icon={<Plus className="size-4" />} onClick={onAdd}>
            Add category
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <ul className="flex flex-col">
        {categories.map((c) => (
          <li key={c.id} className={cn("flex items-center gap-3 border-b border-line/60 py-3 last:border-0", !c.active && "opacity-55")}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium text-ink">{c.name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {c.automatic && <Badge tone="neutral">Automatic</Badge>}
                {!c.active && <Badge tone="neutral">Inactive</Badge>}
                {c.verified ? (
                  <Badge tone="good" icon={<BadgeCheck className="size-3" />}>
                    Verified
                  </Badge>
                ) : (
                  <Badge tone="warning">Not verified</Badge>
                )}
              </div>
            </div>
            <span className="tnum shrink-0 text-[13.5px] font-semibold text-ink">{c.limitAmount === null ? "No limit" : formatRM(c.limitAmount, { decimals: false })}</span>
            {!c.verified && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Check className="size-3.5" />}
                disabled={save.isPending}
                onClick={() =>
                  save.mutate(
                    { id: c.id, values: { verified: true } },
                    { onError: (err) => toast.error("Could not update", errorMessage(err)) },
                  )
                }
              >
                <span className="hidden sm:inline">Mark verified</span>
              </Button>
            )}
            <IconButton size="sm" label={`Edit ${c.name}`} onClick={() => onEdit(c)}>
              <Pencil className="size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function AddYearModal({ open, onClose, years, onAdded }: { open: boolean; onClose: () => void; years: number[]; onAdded: (year: number) => void }) {
  const refresh = useRefresh();
  const toast = useToast();
  const next = (years[0] ?? new Date().getFullYear()) + 1;
  const [year, setYear] = useState(String(next));
  const [copyFrom, setCopyFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    const y = Number(year);
    if (!Number.isInteger(y) || y < 2015 || y > 2100) return setError("Enter a year between 2015 and 2100.");
    if (years.includes(y)) return setError(`Assessment Year ${y} already exists.`);
    setBusy(true);
    setError("");
    try {
      await request("/api/tax/years", { body: { year: y, ...(copyFrom ? { copyFrom: Number(copyFrom) } : {}) } });
      await refresh();
      toast.success(`Assessment Year ${y} added`, "Review its relief limits before relying on them.");
      onAdded(y);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Add assessment year"
      description="Creates the relief categories for a new year. You can then adjust every limit."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} icon={<X className="size-4" />}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Add year
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Year of assessment" htmlFor="ay-year">
          <Input id="ay-year" data-autofocus type="number" min={2015} max={2100} value={year} onChange={(e) => setYear(e.target.value)} />
        </Field>
        <Field label="Start from" htmlFor="ay-copy" hint="Built-in defaults are a starting point only and are marked as not verified.">
          <Select id="ay-copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Built-in defaults for that year</option>
            {years.map((y) => (
              <option key={y} value={y}>
                Copy my categories and limits from {y}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {error && <p className="mt-3 text-[13px] text-critical">{error}</p>}
    </Modal>
  );
}
