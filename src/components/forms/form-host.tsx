"use client";

import { useState } from "react";
import type { Expense } from "@/db/schema";
import type { ReceiptUploadResult } from "@/lib/client/receipts";
import { useAppData } from "@/lib/client/api";
import { yearOf } from "@/lib/finance/dates";
import type { FormRequest } from "./forms-context";
import { ExpenseForm, IncomeForm } from "./transaction-forms";
import { CommitmentForm, SubscriptionForm } from "./recurring-forms";
import { ReceiptUpload } from "./receipt-upload";

/** Turns a scanned receipt into prefilled expense values. */
export function expenseDefaultsFromReceipt(
  receipt: ReceiptUploadResult["receipt"],
  today: string,
  hasTaxCategory: (year: number, code: string) => boolean,
): Partial<Expense> {
  const date = receipt.receiptDate ?? today;
  const tax = receipt.suggestedTaxCode && hasTaxCategory(yearOf(date), receipt.suggestedTaxCode) ? receipt.suggestedTaxCode : null;
  return {
    name: receipt.merchant || receipt.originalName.replace(/\.[^.]+$/, ""),
    merchant: receipt.merchant,
    amount: receipt.amount ?? undefined,
    date,
    category: receipt.category || "Others",
    taxDeductible: Boolean(tax),
    taxCategoryCode: tax,
    taxStatus: "potential",
  };
}

/**
 * Renders whichever entry form is currently requested. Forms are keyed by request so each
 * opening starts from a clean state.
 */
export function FormHost({ request, onClose }: { request: FormRequest | null; onClose: () => void }) {
  const app = useAppData().data;
  // A receipt upload can hand over to the expense form ("create expense from this receipt").
  const [handover, setHandover] = useState<FormRequest | null>(null);
  const [nonce, setNonce] = useState(0);
  const active = handover ?? request;
  const [lastKey, setLastKey] = useState<FormRequest | null>(null);
  if (active !== lastKey) {
    setLastKey(active);
    setNonce((n) => n + 1);
  }

  const close = () => {
    setHandover(null);
    onClose();
  };
  if (!app) return null;
  const kind = active?.kind;

  return (
    <>
      <ExpenseForm
        key={`expense-${nonce}`}
        open={kind === "expense"}
        onClose={close}
        record={active?.kind === "expense" ? active.record : undefined}
        defaults={active?.kind === "expense" ? active.defaults : undefined}
        receiptId={active?.kind === "expense" ? active.receiptId : undefined}
      />
      <IncomeForm
        key={`income-${nonce}`}
        open={kind === "income"}
        onClose={close}
        record={active?.kind === "income" ? active.record : undefined}
        defaults={active?.kind === "income" ? active.defaults : undefined}
      />
      <CommitmentForm
        key={`commitment-${nonce}`}
        open={kind === "commitment"}
        onClose={close}
        record={active?.kind === "commitment" ? active.record : undefined}
        defaults={active?.kind === "commitment" ? active.defaults : undefined}
      />
      <SubscriptionForm
        key={`subscription-${nonce}`}
        open={kind === "subscription"}
        onClose={close}
        record={active?.kind === "subscription" ? active.record : undefined}
        defaults={active?.kind === "subscription" ? active.defaults : undefined}
      />
      <ReceiptUpload
        key={`receipt-${nonce}`}
        open={kind === "receipt"}
        onClose={close}
        link={active?.kind === "receipt" ? active.link : undefined}
        onCreateExpense={(result) =>
          setHandover({
            kind: "expense",
            receiptId: result.receipt.id,
            defaults: expenseDefaultsFromReceipt(result.receipt, app.today, (year, code) =>
              app.data.taxCategories.some((c) => c.year === year && c.code === code && c.active),
            ),
          })
        }
      />
    </>
  );
}
