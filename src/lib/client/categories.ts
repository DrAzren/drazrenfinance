"use client";

import { useMemo } from "react";
import {
  COMMITMENT_CATEGORIES,
  EXPENSE_CATEGORY_GROUPS,
  INCOME_CATEGORIES,
  SUBSCRIPTION_CATEGORIES,
} from "@/lib/constants";
import { useAppData } from "./api";

/** Built-in categories merged with the user's custom ones. */
export function useCategories() {
  const { data } = useAppData();
  return useMemo(() => {
    const custom = (kind: string) => (data?.categories ?? []).filter((c) => c.kind === kind).map((c) => c.name);
    const merge = (base: string[], extra: string[]) => [...base, ...extra.filter((e) => !base.includes(e))];
    const customExpense = custom("expense");
    return {
      expenseGroups: customExpense.length ? [...EXPENSE_CATEGORY_GROUPS, { group: "Custom", categories: customExpense }] : EXPENSE_CATEGORY_GROUPS,
      expense: merge(EXPENSE_CATEGORY_GROUPS.flatMap((g) => g.categories), customExpense),
      income: merge(INCOME_CATEGORIES, custom("income")),
      commitment: merge(COMMITMENT_CATEGORIES, custom("commitment")),
      subscription: merge(SUBSCRIPTION_CATEGORIES, custom("subscription")),
      custom: data?.categories ?? [],
    };
  }, [data?.categories]);
}

/** Stable colour for a category chosen from the six validated series colours, by position in a ranked list. */
export const SERIES_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)"];
export const SERIES_OTHER = "var(--series-other)";
