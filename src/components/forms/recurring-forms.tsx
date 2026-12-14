"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { Commitment, Subscription } from "@/db/schema";
import { BILLING_CYCLES, FREQUENCIES, PAYMENT_METHODS, SUBSCRIPTION_USAGE } from "@/lib/constants";
import { errorMessage, useAppData, useRemove, useSave } from "@/lib/client/api";
import { useCategories } from "@/lib/client/categories";
import { formatDate } from "@/lib/finance/dates";
import { formatRM } from "@/lib/finance/format";
import { annualCost, monthlyEquivalent, periodMonths, subscriptionAnnual, subscriptionMonthly } from "@/lib/finance/recurrence";
import { Button, Field, Input, MoneyInput, Select, Switch, Textarea } from "@/components/ui/primitives";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { CategorySelect, FormGrid, PreviewStat, parseAmount } from "./shared";

// ── Commitment ──────────────────────────────────────────────────────────────
export function CommitmentForm({
  open,
  onClose,
  record,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  record?: Commitment;
  defaults?: Partial<Commitment>;
}) {
  const app = useAppData().data!;
  const cats = useCategories();
  const save = useSave<Commitment>("commitments");
  const remove = useRemove("commitments");
  const toast = useToast();
  const confirm = useConfirm();
  const init = { ...defaults, ...record };

  const [name, setName] = useState(init.name ?? "");
  const [category, setCategory] = useState(init.category ?? "Insurance");
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : "");
  const [frequency, setFrequency] = useState(init.frequency ?? "monthly");
  const [customMonths, setCustomMonths] = useState(init.customMonths ? String(init.customMonths) : "2");
  const [startDate, setStartDate] = useState(init.startDate ?? app.today);
  const [dueDate, setDueDate] = useState(init.dueDate ?? app.today);
  const [endDate, setEndDate] = useState(init.endDate ?? "");
  const [paymentMethod, setPaymentMethod] = useState(init.paymentMethod ?? "");
  const [reminderEnabled, setReminderEnabled] = useState(init.reminderEnabled ?? true);
  const [reminderDays, setReminderDays] = useState(String(init.reminderDays ?? 3));
  const [active, setActive] = useState(init.active ?? true);
  const [notes, setNotes] = useState(init.notes ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const value = parseAmount(amount);
  const months = Number(customMonths) || 0;
  const period = periodMonths(frequency, months);
  const valid = value > 0;
  const monthly = valid ? monthlyEquivalent(value, frequency, months) : 0;
  const yearly = valid ? annualCost(value, frequency, months) : 0;

  async function submit() {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Give the commitment a name";
    if (!(value > 0)) next.amount = "Enter an amount greater than zero";
    if (!startDate) next.startDate = "Choose a start date";
    if (!dueDate) next.dueDate = "Choose the next due date";
    if (frequency === "custom" && !(months >= 1 && months <= 120)) next.customMonths = "Enter 1 to 120 months";
    if (endDate && startDate && endDate < startDate) next.endDate = "Must be after the start date";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await save.mutateAsync({
        id: record?.id,
        values: {
          name: name.trim(),
          category,
          amount: value,
          frequency,
          customMonths: frequency === "custom" ? months : null,
          startDate,
          dueDate,
          endDate: endDate || null,
          paymentMethod,
          reminderEnabled,
          reminderDays: Math.max(0, Math.min(90, Number(reminderDays) || 0)),
          active,
          notes,
        },
      });
      toast.success(record ? "Commitment updated" : "Commitment added", name.trim());
      onClose();
    } catch (err) {
      toast.error("Could not save the commitment", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    if (!record) return;
    const ok = await confirm({
      title: "Delete this commitment?",
      body: `"${record.name}" and its payment history will be removed. To keep the history, mark it inactive instead.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(record.id);
      toast.success("Commitment deleted");
      onClose();
    } catch (err) {
      toast.error("Could not delete the commitment", errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={record ? "Edit commitment" : "Add commitment"}
      description="Loans, insurance, utilities, fees and any other payment you are committed to."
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
            {record ? "Save changes" : "Save commitment"}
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
          <Field label="Commitment name" error={errors.name} htmlFor="com-name">
            <Input id="com-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Life insurance — Great Eastern" data-autofocus maxLength={200} />
          </Field>
          <Field label="Category" htmlFor="com-cat">
            <CategorySelect id="com-cat" kind="commitment" value={category} onChange={setCategory} options={cats.commitment} />
          </Field>
          <Field label="Amount per payment" error={errors.amount} htmlFor="com-amount">
            <MoneyInput id="com-amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Payment frequency" htmlFor="com-freq">
            <Select id="com-freq" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
              {FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </Select>
          </Field>
          {frequency === "custom" && (
            <Field label="Repeats every (months)" error={errors.customMonths} htmlFor="com-custom">
              <Input id="com-custom" type="number" min={1} max={120} value={customMonths} onChange={(e) => setCustomMonths(e.target.value)} />
            </Field>
          )}
        </FormGrid>

        {valid && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {frequency === "once" ? (
              <>
                <PreviewStat label="One-time payment" value={formatRM(value)} />
                <PreviewStat label="Due" value={formatDate(dueDate)} />
              </>
            ) : (
              <>
                <PreviewStat label={period === 1 ? "Monthly payment" : "Monthly equivalent"} value={formatRM(monthly)} tone="emerald" />
                <PreviewStat label="Cost per year" value={formatRM(yearly)} />
                {period > 1 && <PreviewStat label="Reserve each month" value={formatRM(monthly)} tone="gold" />}
              </>
            )}
          </div>
        )}

        <FormGrid>
          <Field label="Start date" error={errors.startDate} htmlFor="com-start" hint="When the commitment began.">
            <Input id="com-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field
            label={frequency === "once" ? "Due date" : "Next due date"}
            error={errors.dueDate}
            htmlFor="com-due"
            hint={frequency === "once" ? undefined : "Later due dates follow from this one."}
          >
            <Input id="com-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          {frequency !== "once" && (
            <Field label="End date" optional error={errors.endDate} htmlFor="com-end" hint="For loans and fixed-term plans.">
              <Input id="com-end" type="date" value={endDate ?? ""} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
          )}
          <Field
            label="Payment method"
            optional
            htmlFor="com-pay"
            hint={paymentMethod === "Auto Debit" ? "Auto-debit payments are marked as paid automatically once due." : undefined}
          >
            <Select id="com-pay" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="">Not specified</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          </Field>
        </FormGrid>

        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-glass p-4">
          <Switch checked={reminderEnabled} onChange={setReminderEnabled} label="Payment reminder" description="Notify me before this payment is due." />
          {reminderEnabled && (
            <Field label="Remind me this many days before" className="max-w-[260px]" htmlFor="com-remind">
              <Input id="com-remind" type="number" min={0} max={90} value={reminderDays} onChange={(e) => setReminderDays(e.target.value)} />
            </Field>
          )}
          {record && (
            <Switch
              checked={active}
              onChange={setActive}
              label="Active"
              description="Switch off when the commitment has ended. It stops counting towards your totals."
            />
          )}
        </div>
        <Field label="Notes" optional htmlFor="com-notes">
          <Textarea id="com-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} placeholder="Policy number, account reference…" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

// ── Subscription ────────────────────────────────────────────────────────────
export function SubscriptionForm({
  open,
  onClose,
  record,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  record?: Subscription;
  defaults?: Partial<Subscription>;
}) {
  const app = useAppData().data!;
  const cats = useCategories();
  const save = useSave<Subscription>("subscriptions");
  const remove = useRemove("subscriptions");
  const toast = useToast();
  const confirm = useConfirm();
  const init = { ...defaults, ...record };

  const [name, setName] = useState(init.name ?? "");
  const [provider, setProvider] = useState(init.provider ?? "");
  const [billingCycle, setBillingCycle] = useState(init.billingCycle ?? "monthly");
  const [price, setPrice] = useState(init.price ? String(init.price) : "");
  const [renewalDate, setRenewalDate] = useState(init.renewalDate ?? app.today);
  const [startDate, setStartDate] = useState(init.startDate ?? "");
  const [paymentMethod, setPaymentMethod] = useState(init.paymentMethod ?? "Credit Card");
  const [category, setCategory] = useState(init.category ?? "Software");
  const [status, setStatus] = useState(init.status ?? "active");
  const [usage, setUsage] = useState(init.usage ?? "unknown");
  const [notes, setNotes] = useState(init.notes ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const value = parseAmount(price);
  const valid = value > 0;

  async function submit() {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Give the subscription a name";
    if (!(value > 0)) next.price = "Enter a price greater than zero";
    if (!renewalDate) next.renewalDate = "Choose the next renewal date";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await save.mutateAsync({
        id: record?.id,
        values: {
          name: name.trim(),
          provider: provider.trim(),
          billingCycle,
          price: value,
          renewalDate,
          startDate: startDate || null,
          paymentMethod,
          category,
          status,
          usage,
          notes,
        },
      });
      toast.success(record ? "Subscription updated" : "Subscription added", name.trim());
      onClose();
    } catch (err) {
      toast.error("Could not save the subscription", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    if (!record) return;
    const ok = await confirm({
      title: "Delete this subscription?",
      body: `"${record.name}" will be removed from your records. If you only stopped paying for it, set its status to Cancelled instead to keep the history.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(record.id);
      toast.success("Subscription deleted");
      onClose();
    } catch (err) {
      toast.error("Could not delete the subscription", errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={record ? "Edit subscription" : "Add subscription"}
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
            {record ? "Save changes" : "Save subscription"}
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
          <Field label="Subscription name" error={errors.name} htmlFor="sub-name">
            <Input id="sub-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Claude Pro" data-autofocus maxLength={200} />
          </Field>
          <Field label="Provider" optional htmlFor="sub-provider">
            <Input id="sub-provider" value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="e.g. Anthropic" maxLength={200} />
          </Field>
          <Field label="Price per billing" error={errors.price} htmlFor="sub-price">
            <MoneyInput id="sub-price" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="Billing" htmlFor="sub-cycle">
            <Select id="sub-cycle" value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)}>
              {BILLING_CYCLES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
        </FormGrid>
        {valid && (
          <div className="grid grid-cols-2 gap-2">
            <PreviewStat
              label={billingCycle === "monthly" ? "Per month" : "Monthly equivalent"}
              value={formatRM(subscriptionMonthly({ price: value, billingCycle }))}
              tone="emerald"
            />
            <PreviewStat label="Per year" value={formatRM(subscriptionAnnual({ price: value, billingCycle }))} />
          </div>
        )}
        <FormGrid>
          <Field label="Next renewal date" error={errors.renewalDate} htmlFor="sub-renew">
            <Input id="sub-renew" type="date" value={renewalDate} onChange={(e) => setRenewalDate(e.target.value)} />
          </Field>
          <Field label="Category" htmlFor="sub-cat">
            <CategorySelect id="sub-cat" kind="subscription" value={category} onChange={setCategory} options={cats.subscription} />
          </Field>
          <Field label="Payment method" optional htmlFor="sub-pay">
            <Select id="sub-pay" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="">Not specified</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="sub-status">
            <Select id="sub-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </Field>
          <Field label="How often do you use it?" htmlFor="sub-usage" hint="Used to spot subscriptions you may not need.">
            <Select id="sub-usage" value={usage} onChange={(e) => setUsage(e.target.value)}>
              {SUBSCRIPTION_USAGE.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subscribed since" optional htmlFor="sub-start">
            <Input id="sub-start" type="date" value={startDate ?? ""} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
        </FormGrid>
        <Field label="Notes" optional htmlFor="sub-notes">
          <Textarea id="sub-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} placeholder="Plan tier, shared with…" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
