"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Lightbulb, Trash2 } from "lucide-react";
import type { Expense, Income } from "@/db/schema";
import { PAYMENT_METHODS, RECURRENCES, TAX_STATUSES } from "@/lib/constants";
import { errorMessage, request, useAppData, useRefresh, useRemove, useSave } from "@/lib/client/api";
import { useCategories } from "@/lib/client/categories";
import { uploadReceipt } from "@/lib/client/receipts";
import { yearOf } from "@/lib/finance/dates";
import { suggestTaxCategory } from "@/lib/finance/tax-suggest";
import { Button, Field, Input, MoneyInput, Select, Switch, Textarea, cn } from "@/components/ui/primitives";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { AttachmentField, CategorySelect, FormGrid, parseAmount } from "./shared";

function useAttachmentToast() {
  const toast = useToast();
  return (result: Awaited<ReturnType<typeof uploadReceipt>>) => {
    if (result.drive.status === "uploaded") toast.success("Receipt uploaded to Google Drive", result.receipt.driveFolderPath ?? undefined);
    else if (result.drive.status === "failed") toast.warning("Receipt saved in the app, but the Google Drive upload failed", result.drive.message);
    else toast.info("Receipt saved in the app", "Google Drive is not connected, so no copy was sent there.");
  };
}

// ── Expense ─────────────────────────────────────────────────────────────────
export function ExpenseForm({
  open,
  onClose,
  record,
  defaults,
  receiptId,
}: {
  open: boolean;
  onClose: () => void;
  record?: Expense;
  defaults?: Partial<Expense>;
  receiptId?: string;
}) {
  const app = useAppData().data!;
  const cats = useCategories();
  const save = useSave<Expense>("expenses");
  const remove = useRemove("expenses");
  const refresh = useRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const attachmentToast = useAttachmentToast();
  const init = { ...defaults, ...record };

  const [name, setName] = useState(init.name ?? "");
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : "");
  const [category, setCategory] = useState(init.category ?? "Food & Beverage");
  const [date, setDate] = useState(init.date ?? app.today);
  const [paymentMethod, setPaymentMethod] = useState(init.paymentMethod ?? "");
  const [merchant, setMerchant] = useState(init.merchant ?? "");
  const [notes, setNotes] = useState(init.notes ?? "");
  const [taxDeductible, setTaxDeductible] = useState(init.taxDeductible ?? false);
  const [taxCategoryCode, setTaxCategoryCode] = useState(init.taxCategoryCode ?? "");
  const [taxStatus, setTaxStatus] = useState(init.taxStatus ?? "potential");
  const [recurring, setRecurring] = useState(init.recurring ?? false);
  const [recurrence, setRecurrence] = useState(init.recurrence ?? "monthly");
  const [file, setFile] = useState<File | null>(null);
  const [more, setMore] = useState(Boolean(record) || Boolean(init.taxDeductible) || Boolean(init.merchant));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const year = yearOf(date || app.today);
  const taxCategories = useMemo(
    () => app.data.taxCategories.filter((c) => c.year === year && c.active && !c.automatic),
    [app.data.taxCategories, year],
  );
  const suggestion = useMemo(
    () => (name.trim().length >= 3 ? suggestTaxCategory({ name, merchant, category, notes }, taxCategories.map((c) => c.code)) : null),
    [name, merchant, category, notes, taxCategories],
  );
  const suggestedCategory = suggestion ? taxCategories.find((c) => c.code === suggestion.code) : undefined;
  const financial = ["Loan Payments", "Credit Card Payments", "Insurance"].includes(category);

  function reset(keep: boolean) {
    setName("");
    setAmount("");
    setMerchant("");
    setNotes("");
    setTaxDeductible(false);
    setTaxCategoryCode("");
    setRecurring(false);
    setFile(null);
    setErrors({});
    if (!keep) setCategory("Food & Beverage");
  }

  async function submit(another: boolean) {
    const value = parseAmount(amount);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Give the expense a name";
    if (!(value > 0)) next.amount = "Enter an amount greater than zero";
    if (!category) next.category = "Choose a category";
    if (!date) next.date = "Choose a date";
    if (taxDeductible && !taxCategoryCode) next.tax = "Choose a relief category, or switch off tax-deductible";
    setErrors(next);
    if (Object.keys(next).length) {
      if (next.tax) setMore(true);
      return;
    }
    setBusy(true);
    try {
      const saved = await save.mutateAsync({
        id: record?.id,
        values: {
          name: name.trim(),
          amount: value,
          category,
          date,
          paymentMethod,
          merchant: merchant.trim(),
          notes,
          taxDeductible,
          taxCategoryCode: taxDeductible ? taxCategoryCode : null,
          taxStatus,
          recurring,
          recurrence,
        },
      });
      if (receiptId && !record) {
        await request(`/api/receipts/${receiptId}`, { method: "PATCH", body: { linkedType: "expense", linkedId: saved.id } });
      }
      if (file) {
        try {
          attachmentToast(await uploadReceipt(file, { linkedType: "expense", linkedId: saved.id }));
        } catch (err) {
          toast.error("The expense was saved, but the receipt was not uploaded", errorMessage(err));
        }
      }
      await refresh();
      toast.success(record ? "Expense updated" : "Expense added", `${name.trim()} · RM ${value.toFixed(2)}`);
      if (another) reset(true);
      else onClose();
    } catch (err) {
      toast.error("Could not save the expense", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    if (!record) return;
    const ok = await confirm({
      title: "Delete this expense?",
      body: `"${record.name}" will be removed, along with its tax relief record. Attached receipts stay in the vault.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(record.id);
      toast.success("Expense deleted");
      onClose();
    } catch (err) {
      toast.error("Could not delete the expense", errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={record ? "Edit expense" : "Add expense"}
      description={record ? undefined : "Amount, name and category are enough — everything else is optional."}
      footer={
        <>
          {record && (
            <Button variant="danger" onClick={del} icon={<Trash2 className="size-4" />} className="mr-auto">
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {!record && (
            <Button variant="secondary" loading={busy} onClick={() => submit(true)}>
              Save &amp; add another
            </Button>
          )}
          <Button variant="primary" loading={busy} onClick={() => submit(false)}>
            {record ? "Save changes" : "Save expense"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <FormGrid>
          <Field label="Amount" error={errors.amount} htmlFor="exp-amount">
            <MoneyInput id="exp-amount" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus className="h-12 text-lg font-semibold" />
          </Field>
          <Field label="Date" error={errors.date} htmlFor="exp-date">
            <Input id="exp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-12" />
          </Field>
          <Field label="Expense name" error={errors.name} htmlFor="exp-name">
            <Input id="exp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lunch with team" maxLength={200} />
          </Field>
          <Field label="Category" error={errors.category} htmlFor="exp-cat">
            <CategorySelect id="exp-cat" kind="expense" value={category} onChange={setCategory} options={cats.expense} groups={cats.expenseGroups} />
          </Field>
        </FormGrid>
        {financial && (
          <p className="rounded-xl border border-warning/20 bg-warning-soft px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-2">
            If this payment is already listed under Commitments, do not record it here as well — commitments are counted in your cash flow automatically.
          </p>
        )}

        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          className="flex items-center gap-1.5 self-start text-[13px] font-medium text-emerald-bright"
          aria-expanded={more}
        >
          <ChevronDown className={cn("size-4 transition-transform", more && "rotate-180")} />
          {more ? "Fewer details" : "More details — merchant, receipt, tax relief, recurring"}
        </button>

        {more && (
          <div className="flex flex-col gap-4">
            <FormGrid>
              <Field label="Merchant / vendor" optional htmlFor="exp-merchant">
                <Input id="exp-merchant" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Jaya Grocer" maxLength={200} />
              </Field>
              <Field label="Payment method" optional htmlFor="exp-pay">
                <Select id="exp-pay" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="">Not specified</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
              </Field>
            </FormGrid>
            <AttachmentField
              label="Receipt"
              file={file}
              onChange={setFile}
              hint={
                app.integrations.drive.connected
                  ? "Uploaded to your Google Drive vault and linked to this expense."
                  : "Stored in the app and linked to this expense. Connect Google Drive in Settings to keep a copy there."
              }
            />
            <Field label="Notes" optional htmlFor="exp-notes">
              <Textarea id="exp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
            </Field>

            <div className="rounded-2xl border border-line bg-glass p-4">
              <Switch
                checked={taxDeductible}
                onChange={(v) => {
                  setTaxDeductible(v);
                  if (v && !taxCategoryCode && suggestion) setTaxCategoryCode(suggestion.code);
                }}
                label="Potentially tax-deductible"
                description={`Track this expense against a YA ${year} relief category in the Tax Manager.`}
              />
              {!taxDeductible && suggestedCategory && (
                <button
                  type="button"
                  onClick={() => {
                    setTaxDeductible(true);
                    setTaxCategoryCode(suggestedCategory.code);
                  }}
                  className="mt-3 flex w-full items-start gap-2 rounded-xl border border-gold/25 bg-gold-soft px-3 py-2 text-left text-[12.5px] leading-snug text-ink"
                >
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-gold" />
                  <span>
                    Suggestion: this may fall under <strong>{suggestedCategory.name}</strong>. {suggestion?.reason}. Tap to tag it as potentially eligible.
                  </span>
                </button>
              )}
              {taxDeductible && (
                <FormGrid className="mt-4">
                  <Field label="Relief category" error={errors.tax} htmlFor="exp-taxcat">
                    <Select id="exp-taxcat" value={taxCategoryCode} onChange={(e) => setTaxCategoryCode(e.target.value)}>
                      <option value="">Select a category</option>
                      {taxCategories.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Eligibility status" htmlFor="exp-taxstatus">
                    <Select id="exp-taxstatus" value={taxStatus} onChange={(e) => setTaxStatus(e.target.value)}>
                      {TAX_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {taxCategories.length === 0 && (
                    <p className="text-[12.5px] text-warning sm:col-span-2">
                      No relief categories exist for YA {year} yet. Add the year in the Tax Manager first.
                    </p>
                  )}
                </FormGrid>
              )}
            </div>

            {!record?.recurringParentId && (
              <div className="rounded-2xl border border-line bg-glass p-4">
                <Switch
                  checked={recurring}
                  onChange={setRecurring}
                  label="Recurring expense"
                  description="Posted again automatically on each due date, starting from the date above."
                />
                {recurring && (
                  <Field label="Repeats" className="mt-4 max-w-[220px]" htmlFor="exp-rec">
                    <Select id="exp-rec" value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
                      {RECURRENCES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
            )}
          </div>
        )}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

// ── Income ──────────────────────────────────────────────────────────────────
export function IncomeForm({
  open,
  onClose,
  record,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  record?: Income;
  defaults?: Partial<Income>;
}) {
  const app = useAppData().data!;
  const cats = useCategories();
  const save = useSave<Income>("incomes");
  const remove = useRemove("incomes");
  const refresh = useRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const attachmentToast = useAttachmentToast();
  const init = { ...defaults, ...record };

  const [description, setDescription] = useState(init.description ?? "");
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : "");
  const [category, setCategory] = useState(init.category ?? "Salary");
  const [date, setDate] = useState(init.date ?? app.today);
  const [source, setSource] = useState(init.source ?? "");
  const [recurring, setRecurring] = useState(init.recurring ?? false);
  const [recurrence, setRecurrence] = useState(init.recurrence ?? "monthly");
  const [notes, setNotes] = useState(init.notes ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit() {
    const value = parseAmount(amount);
    const next: Record<string, string> = {};
    if (!description.trim()) next.description = "Describe the income";
    if (!(value > 0)) next.amount = "Enter an amount greater than zero";
    if (!date) next.date = "Choose a date";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const saved = await save.mutateAsync({
        id: record?.id,
        values: { description: description.trim(), amount: value, category, date, source: source.trim(), recurring, recurrence, notes },
      });
      if (file) {
        try {
          attachmentToast(await uploadReceipt(file, { linkedType: "income", linkedId: saved.id }));
        } catch (err) {
          toast.error("The income was saved, but the document was not uploaded", errorMessage(err));
        }
      }
      await refresh();
      toast.success(record ? "Income updated" : "Income added", `${description.trim()} · RM ${value.toFixed(2)}`);
      onClose();
    } catch (err) {
      toast.error("Could not save the income", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    if (!record) return;
    const ok = await confirm({ title: "Delete this income?", body: `"${record.description}" will be removed.`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await remove.mutateAsync(record.id);
      toast.success("Income deleted");
      onClose();
    } catch (err) {
      toast.error("Could not delete the income", errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={record ? "Edit income" : "Add income"}
      footer={
        <>
          {record && (
            <Button variant="danger" onClick={del} icon={<Trash2 className="size-4" />} className="mr-auto">
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {record ? "Save changes" : "Save income"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <FormGrid>
          <Field label="Amount" error={errors.amount} htmlFor="inc-amount">
            <MoneyInput id="inc-amount" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus className="h-12 text-lg font-semibold" />
          </Field>
          <Field label="Date received" error={errors.date} htmlFor="inc-date">
            <Input id="inc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-12" />
          </Field>
          <Field label="Description" error={errors.description} htmlFor="inc-desc">
            <Input id="inc-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. December salary" maxLength={200} />
          </Field>
          <Field label="Category" htmlFor="inc-cat">
            <CategorySelect id="inc-cat" kind="income" value={category} onChange={setCategory} options={cats.income} />
          </Field>
          <Field label="Income source" optional htmlFor="inc-source" className="sm:col-span-2">
            <Input id="inc-source" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Employer, clinic, publisher or client" maxLength={200} />
          </Field>
        </FormGrid>
        {!record?.recurringParentId && (
          <div className="rounded-2xl border border-line bg-glass p-4">
            <Switch
              checked={recurring}
              onChange={setRecurring}
              label="Recurring income"
              description="Posted again automatically on each due date. Leave off for one-time income."
            />
            {recurring && (
              <Field label="Repeats" className="mt-4 max-w-[220px]" htmlFor="inc-rec">
                <Select id="inc-rec" value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
                  {RECURRENCES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        )}
        <AttachmentField label="Supporting document" file={file} onChange={setFile} hint="Payslip, invoice or statement." />
        <Field label="Notes" optional htmlFor="inc-notes">
          <Textarea id="inc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
