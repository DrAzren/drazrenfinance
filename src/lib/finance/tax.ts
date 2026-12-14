import type { Receipt, TaxCategory, TaxRecord } from "@/db/schema";
import { round2 } from "./format";

export type TaxCategorySummary = {
  category: TaxCategory;
  records: TaxRecord[];
  /** Everything recorded against the category */
  totalSpent: number;
  confirmed: number;
  potential: number;
  needsVerification: number;
  /** Amount that counts towards relief: recorded total capped at the limit (automatic reliefs count in full) */
  eligible: number;
  /** Limit minus eligible; null when the category has no fixed limit */
  remaining: number | null;
  /** Percentage of the limit used; null when the category has no fixed limit */
  utilised: number | null;
  /** Recorded spend above the limit, which earns no further relief */
  overLimit: number;
  receiptCount: number;
  /** Records without any supporting document */
  missingReceipts: number;
};

export type TaxYearSummary = {
  year: number;
  categories: TaxCategorySummary[];
  totalEligible: number;
  totalConfirmed: number;
  totalPotential: number;
  totalNeedsVerification: number;
  totalSpent: number;
  /** Expense-based categories with a limit and nothing recorded */
  unused: TaxCategorySummary[];
  /** Categories whose limit has not been marked as verified against LHDN */
  unverifiedLimits: number;
};

/** Receipts attached to a tax record directly or to the expense it mirrors. */
export function receiptsForRecord(record: TaxRecord, receipts: Receipt[]): Receipt[] {
  return receipts.filter(
    (r) =>
      (r.linkedType === "tax" && r.linkedId === record.id) ||
      (record.expenseId !== null && r.linkedType === "expense" && r.linkedId === record.expenseId),
  );
}

export function taxYearSummary(year: number, categories: TaxCategory[], records: TaxRecord[], receipts: Receipt[]): TaxYearSummary {
  const cats = categories.filter((c) => c.year === year && c.active).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const yearRecords = records.filter((r) => r.year === year);

  const summaries: TaxCategorySummary[] = cats.map((category) => {
    const recs = yearRecords.filter((r) => r.categoryCode === category.code).sort((a, b) => b.date.localeCompare(a.date));
    const by = (status: string) => round2(recs.filter((r) => r.status === status).reduce((t, r) => t + r.amount, 0));
    const totalSpent = round2(recs.reduce((t, r) => t + r.amount, 0));
    const limit = category.limitAmount;
    let eligible: number;
    if (category.automatic) eligible = limit ?? totalSpent;
    else eligible = limit === null ? totalSpent : Math.min(totalSpent, limit);
    eligible = round2(eligible);
    const receiptCounts = recs.map((r) => receiptsForRecord(r, receipts).length);
    return {
      category,
      records: recs,
      totalSpent,
      confirmed: by("confirmed"),
      potential: by("potential"),
      needsVerification: by("needs_verification"),
      eligible,
      remaining: limit === null ? null : round2(Math.max(0, limit - eligible)),
      utilised: limit === null || limit === 0 ? null : Math.min(100, (eligible / limit) * 100),
      overLimit: limit === null || category.automatic ? 0 : round2(Math.max(0, totalSpent - limit)),
      receiptCount: receiptCounts.reduce((a, b) => a + b, 0),
      missingReceipts: category.automatic ? 0 : receiptCounts.filter((n) => n === 0).length,
    };
  });

  return {
    year,
    categories: summaries,
    totalEligible: round2(summaries.reduce((t, s) => t + s.eligible, 0)),
    totalConfirmed: round2(summaries.reduce((t, s) => t + s.confirmed, 0)),
    totalPotential: round2(summaries.reduce((t, s) => t + s.potential, 0)),
    totalNeedsVerification: round2(summaries.reduce((t, s) => t + s.needsVerification, 0)),
    totalSpent: round2(summaries.reduce((t, s) => t + s.totalSpent, 0)),
    unused: summaries.filter((s) => !s.category.automatic && s.category.limitAmount !== null && s.totalSpent === 0),
    unverifiedLimits: summaries.filter((s) => !s.category.verified).length,
  };
}

export type ChecklistItem = { id: string; label: string; detail: string; done: boolean; auto: boolean };

/** Tax-filing preparation checklist. Items marked `auto` are ticked from the recorded data. */
export function taxChecklist(summary: TaxYearSummary): ChecklistItem[] {
  const expenseBased = summary.categories.filter((c) => !c.category.automatic);
  const missing = expenseBased.reduce((t, c) => t + c.missingReceipts, 0);
  const unresolved = expenseBased.reduce((t, c) => t + c.records.filter((r) => r.status !== "confirmed").length, 0);
  const hasRecords = expenseBased.some((c) => c.records.length > 0);
  return [
    {
      id: "limits",
      label: `Verify relief limits for YA ${summary.year}`,
      detail:
        summary.unverifiedLimits === 0
          ? "Every category limit is marked as verified against LHDN."
          : `${summary.unverifiedLimits} categor${summary.unverifiedLimits === 1 ? "y is" : "ies are"} still using unverified limits.`,
      done: summary.unverifiedLimits === 0,
      auto: true,
    },
    {
      id: "records",
      label: "Record all tax-related expenses",
      detail: hasRecords ? "Expenses have been recorded against relief categories." : "No tax-related expenses recorded for this year yet.",
      done: hasRecords,
      auto: true,
    },
    {
      id: "receipts",
      label: "Attach a receipt to every claim",
      detail: missing === 0 ? "Every recorded claim has a supporting document." : `${missing} record${missing === 1 ? "" : "s"} without a receipt.`,
      done: hasRecords && missing === 0,
      auto: true,
    },
    {
      id: "confirm",
      label: "Review potential and unverified items",
      detail:
        unresolved === 0
          ? "Every record is marked as confirmed eligible."
          : `${unresolved} record${unresolved === 1 ? " is" : "s are"} still marked potential or needing verification.`,
      done: hasRecords && unresolved === 0,
      auto: true,
    },
    { id: "ea", label: "Collect EA form (Borang EA) from each employer", detail: "Shows employment income, EPF, SOCSO and PCB deducted.", done: false, auto: false },
    { id: "pcb", label: "Total up PCB / MTD already deducted", detail: "Monthly tax deductions offset the tax payable.", done: false, auto: false },
    { id: "other-income", label: "Compile non-employment income", detail: "Clinic, consultation, speaking fees, royalties and rental, with supporting statements.", done: false, auto: false },
    { id: "statements", label: "Download annual statements", detail: "EPF, PRS, SSPN, insurance premium and housing-loan interest statements.", done: false, auto: false },
    { id: "zakat", label: "Gather zakat and approved-donation receipts", detail: "Zakat is a rebate; approved donations are deductions, separate from reliefs.", done: false, auto: false },
    { id: "file", label: "File via MyTax (e-Filing) before the deadline", detail: "Check the LHDN deadline for your form type (BE or B) for this year of assessment.", done: false, auto: false },
    { id: "keep", label: "Keep all documents for 7 years", detail: "LHDN may request supporting documents for up to seven years.", done: false, auto: false },
  ];
}
