"use client";

import { createContext, useContext } from "react";
import type { Commitment, Expense, Income, Subscription } from "@/db/schema";

/** Which entry form is open, and the record being edited or the values to prefill. */
export type FormRequest =
  | { kind: "income"; record?: Income; defaults?: Partial<Income> }
  | { kind: "expense"; record?: Expense; defaults?: Partial<Expense>; receiptId?: string }
  | { kind: "commitment"; record?: Commitment; defaults?: Partial<Commitment> }
  | { kind: "subscription"; record?: Subscription; defaults?: Partial<Subscription> }
  | { kind: "receipt"; link?: { type: "expense" | "income" | "tax" | "commitment"; id: string; label: string } };

export type FormKind = FormRequest["kind"];

export const FormsContext = createContext<{ openForm: (req: FormRequest) => void } | null>(null);

/** Open any of the app's entry forms from anywhere (pages, quick-add button, empty states). */
export function useForms() {
  const ctx = useContext(FormsContext);
  if (!ctx) throw new Error("useForms must be used inside the app shell");
  return ctx;
}
