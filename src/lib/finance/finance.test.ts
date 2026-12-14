import { describe, expect, it } from "vitest";
import type { Commitment, Expense, Goal, Income, Payment, Subscription, TaxCategory, TaxRecord } from "@/db/schema";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { addMonths, diffDays, monthsBetween, previousRange, resolveRange } from "./dates";
import { formatRM } from "./format";
import { annualCost, commitmentDue, monthlyEquivalent, nextRenewal, occurrencesBetween, recurringDates } from "./recurrence";
import { budgetStatuses, categoryBreakdown, commitmentTotals, incomeBasis, isIncomePending, monthSummary, overview, rangeSummary, typicalMonth, upcomingPayments, type Dataset } from "./summary";
import { healthScore } from "./health";
import { analyseSubscriptions, budgetRecommendations, goalPlan, unusualSpending } from "./insights";
import { taxYearSummary } from "./tax";
import { buildNotifications } from "./notifications";
import { suggestTaxCategory } from "./tax-suggest";
import { pdfSafe } from "@/lib/client/export";

const meta = (id: string) => ({ id, userId: "u1", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", isDemo: false });

const commitment = (over: Partial<Commitment>): Commitment => ({
  ...meta(over.id ?? "c1"),
  name: "Commitment",
  category: "Insurance",
  amount: 100,
  frequency: "monthly",
  customMonths: null,
  startDate: "2025-01-01",
  dueDate: "2026-01-05",
  endDate: null,
  paymentMethod: "",
  reminderEnabled: true,
  reminderDays: 3,
  active: true,
  notes: "",
  ...over,
});

const sub = (over: Partial<Subscription>): Subscription => ({
  ...meta(over.id ?? "s1"),
  name: "Sub",
  provider: "",
  billingCycle: "monthly",
  price: 50,
  renewalDate: "2026-01-10",
  startDate: null,
  cancelledDate: null,
  paymentMethod: "",
  category: "Other",
  status: "active",
  usage: "unknown",
  notes: "",
  ...over,
});

const expense = (over: Partial<Expense>): Expense => ({
  ...meta(over.id ?? Math.random().toString(36).slice(2)),
  name: "Expense",
  amount: 10,
  category: "Groceries",
  date: "2026-12-01",
  paymentMethod: "",
  merchant: "",
  notes: "",
  taxDeductible: false,
  taxCategoryCode: null,
  taxStatus: "potential",
  recurring: false,
  recurrence: "monthly",
  recurringParentId: null,
  ...over,
});

const income = (over: Partial<Income>): Income => ({
  ...meta(over.id ?? Math.random().toString(36).slice(2)),
  description: "Salary",
  category: "Salary",
  amount: 10000,
  date: "2026-12-25",
  source: "",
  recurring: false,
  recurrence: "monthly",
  recurringParentId: null,
  notes: "",
  ...over,
});

const dataset = (over: Partial<Dataset> = {}): Dataset => ({
  incomes: [],
  expenses: [],
  commitments: [],
  subscriptions: [],
  payments: [],
  budgets: [],
  goals: [],
  goalContributions: [],
  taxCategories: [],
  taxRecords: [],
  receipts: [],
  settings: DEFAULT_SETTINGS,
  ...over,
});

describe("dates", () => {
  it("clamps month-end when adding months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonths("2026-03-15", -4)).toBe("2025-11-15");
  });
  it("lists months and measures days", () => {
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(diffDays("2026-12-13", "2026-12-25")).toBe(12);
  });
  it("resolves presets and the previous period", () => {
    expect(resolveRange("last_3_months", "2026-12-13")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(previousRange({ from: "2026-10-01", to: "2026-12-31" })).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(previousRange({ from: "2026-12-05", to: "2026-12-14" })).toEqual({ from: "2026-11-25", to: "2026-12-04" });
  });
});

describe("recurrence", () => {
  it("computes the monthly equivalent of an annual commitment (the RM2,400 example)", () => {
    expect(monthlyEquivalent(2400, "annual")).toBe(200);
    expect(monthlyEquivalent(900, "quarterly")).toBe(300);
    expect(monthlyEquivalent(600, "semiannual")).toBe(100);
    expect(monthlyEquivalent(1000, "custom", 4)).toBe(250);
    expect(monthlyEquivalent(5000, "once")).toBe(0);
    expect(annualCost(200, "monthly")).toBe(2400);
  });
  it("keeps the anchor day across short months", () => {
    expect(occurrencesBetween("2026-01-31", 1, "2026-01-01", "2026-04-30")).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(occurrencesBetween("2026-06-15", 12, "2024-01-01", "2027-12-31")).toEqual(["2024-06-15", "2025-06-15", "2026-06-15", "2027-06-15"]);
  });
  it("tracks paid, upcoming and overdue occurrences", () => {
    const c = commitment({ dueDate: "2026-01-05" });
    const today = "2026-12-13";
    expect(commitmentDue(c, [], today)).toMatchObject({ due: "2026-12-05", status: "overdue", daysUntil: -8 });
    const paid: Payment = { ...meta("p1"), kind: "commitment", refId: "c1", dueDate: "2026-12-05", paidAt: "2026-12-05", amount: 100, note: "" };
    expect(commitmentDue(c, [paid], today)).toMatchObject({ due: "2027-01-05", status: "paid", lastPaid: "2026-12-05" });
    const later = commitment({ dueDate: "2026-01-28" });
    expect(commitmentDue(later, [], today)).toMatchObject({ due: "2026-11-28", status: "overdue", daysUntil: -15 });
    const auto = commitment({ dueDate: "2026-01-28", paymentMethod: "Auto Debit" });
    expect(commitmentDue(auto, [], today)).toMatchObject({ due: "2026-12-28", status: "upcoming", daysUntil: 15 });
  });
  it("does not report arrears from before the record was created", () => {
    const c = commitment({ dueDate: "2026-01-05", createdAt: "2026-12-10T00:00:00.000Z" });
    expect(commitmentDue(c, [], "2026-12-13")).toMatchObject({ due: "2027-01-05", status: "upcoming" });
  });
  it("handles one-time payments and renewals", () => {
    const once = commitment({ frequency: "once", dueDate: "2026-12-20" });
    expect(commitmentDue(once, [], "2026-12-13")).toMatchObject({ due: "2026-12-20", status: "upcoming" });
    expect(nextRenewal(sub({ renewalDate: "2026-01-10" }), "2026-12-13")).toBe("2027-01-10");
    expect(nextRenewal(sub({ renewalDate: "2026-03-01", billingCycle: "annual" }), "2026-12-13")).toBe("2027-03-01");
    expect(nextRenewal(sub({ status: "cancelled" }), "2026-12-13")).toBeNull();
  });
  it("lists the dates a recurring transaction should be posted", () => {
    expect(recurringDates("2026-10-25", "monthly", "2026-12-26")).toEqual(["2026-11-25", "2026-12-25"]);
    expect(recurringDates("2026-12-01", "weekly", "2026-12-16")).toEqual(["2026-12-08", "2026-12-15"]);
  });
});

describe("summary", () => {
  const data = dataset({
    incomes: [income({ amount: 10000, date: "2026-12-25" }), income({ amount: 9000, date: "2026-11-25" })],
    expenses: [
      expense({ amount: 400, category: "Groceries", date: "2026-12-03" }),
      expense({ amount: 600, category: "Shopping", date: "2026-12-10" }),
      expense({ amount: 500, category: "Groceries", date: "2026-11-10" }),
    ],
    commitments: [commitment({ id: "a", amount: 2400, frequency: "annual", dueDate: "2026-06-01" }), commitment({ id: "b", amount: 1500, category: "House Installment" })],
    subscriptions: [sub({ price: 120, billingCycle: "annual" }), sub({ id: "s2", price: 50 })],
  });
  it("builds a month on a reserve basis", () => {
    const m = monthSummary(data, "2026-12");
    expect(m).toMatchObject({ income: 10000, expenses: 1000, commitments: 1700, subscriptions: 60, outflow: 2760, net: 7240 });
    expect(m.savingsRate).toBeCloseTo(72.4);
  });
  it("totals commitments and ranges", () => {
    expect(commitmentTotals(data.commitments)).toMatchObject({ monthlyBilled: 1500, periodicAnnual: 2400, monthlyEquivalent: 1700, annualTotal: 20400, debtMonthly: 1500 });
    const r = rangeSummary(data, { from: "2026-11-01", to: "2026-12-31" });
    expect(r).toMatchObject({ income: 19000, expenses: 1500, commitments: 3400, subscriptions: 120 });
    expect(categoryBreakdown(data.expenses, { from: "2026-12-01", to: "2026-12-31" })[0]).toMatchObject({ category: "Shopping", amount: 600, share: 60 });
  });
  it("flags budget thresholds", () => {
    const b = (category: string, amount: number) => ({ ...meta(category), category, amount, notes: "" });
    const s = budgetStatuses({ budgets: [b("Groceries", 500), b("Shopping", 500), b("Petrol", 100)], expenses: data.expenses }, "2026-12");
    expect(s.map((x) => [x.budget.category, x.level])).toEqual([
      ["Shopping", "over"],
      ["Groceries", "warn75"],
      ["Petrol", "ok"],
    ]);
  });
  it("lists upcoming payments in date order", () => {
    const up = upcomingPayments(data, "2026-12-13", 45);
    expect(up.map((u) => u.due)).toEqual([...up.map((u) => u.due)].sort());
    expect(up.find((u) => u.id === "b")).toMatchObject({ status: "overdue", kind: "loan" });
  });
});

describe("health score", () => {
  it("needs income before scoring", () => {
    expect(healthScore(dataset(), "2026-12").score).toBeNull();
  });
  it("scores a healthy profile above a stretched one", () => {
    const months = ["2026-09", "2026-10", "2026-11", "2026-12"];
    const healthy = dataset({
      incomes: months.map((m) => income({ amount: 10000, date: `${m}-25` })),
      expenses: months.map((m) => expense({ amount: 3000, date: `${m}-10` })),
      commitments: [commitment({ amount: 2000, category: "House Installment" })],
      goals: [{ ...meta("g"), name: "EF", type: "emergency", targetAmount: 40000, currentAmount: 36000, targetDate: null, monthlyContribution: 500, notes: "" } as Goal],
    });
    const stretched = dataset({
      incomes: months.map((m) => income({ amount: 10000, date: `${m}-25` })),
      expenses: months.map((m) => expense({ amount: 4500, date: `${m}-10` })),
      commitments: [commitment({ amount: 5500, category: "House Installment" })],
      subscriptions: [sub({ price: 900 })],
    });
    const a = healthScore(healthy, "2026-12");
    const b = healthScore(stretched, "2026-12");
    expect(a.score).toBeGreaterThan(80);
    expect(b.score).toBeLessThan(40);
    expect(a.factors).toHaveLength(7);
  });
});

describe("insights", () => {
  it("finds duplicate and unused subscriptions", () => {
    const f = analyseSubscriptions(
      [sub({ id: "1", name: "ChatGPT Plus" }), sub({ id: "2", name: "Claude Pro" }), sub({ id: "3", name: "Adobe", usage: "rarely", price: 249 })],
      10000,
    );
    expect(f.some((x) => x.kind === "duplicate" && x.subscriptionIds.length === 2)).toBe(true);
    expect(f.find((x) => x.kind === "unused")).toMatchObject({ potentialAnnualSaving: 2988 });
  });
  it("detects a category spike", () => {
    const history = ["2026-09", "2026-10", "2026-11"].map((m) => expense({ amount: 300, category: "Shopping", date: `${m}-05` }));
    const spikes = unusualSpending([...history, expense({ amount: 2000, category: "Shopping", date: "2026-12-05" })], "2026-12");
    expect(spikes[0]).toMatchObject({ kind: "category_spike", category: "Shopping", baseline: 300 });
  });
  it("recommends budgets from history", () => {
    const expenses = ["2026-09", "2026-10", "2026-11"].map((m) => expense({ amount: 450, category: "Petrol", date: `${m}-05` }));
    const rec = budgetRecommendations({ expenses, budgets: [] }, "2026-12");
    expect(rec[0]).toMatchObject({ category: "Petrol", average: 450, suggested: 500, currentBudget: null });
  });
  it("works out what a goal needs each month", () => {
    const goal = { ...meta("g"), name: "Laptop", type: "purchase", targetAmount: 8000, currentAmount: 2000, targetDate: "2027-06-30", monthlyContribution: 500, notes: "" } as Goal;
    const plan = goalPlan(goal, "2026-12-13");
    expect(plan).toMatchObject({ remaining: 6000, monthsLeft: 6, requiredMonthly: 1000, status: "behind", projectedYM: "2027-12" });
  });
});

describe("tax", () => {
  const cat = (code: string, limitAmount: number | null, automatic = false): TaxCategory => ({
    ...meta(code),
    year: 2026,
    code,
    name: code,
    description: "",
    limitAmount,
    automatic,
    verified: false,
    sourceNote: "",
    sortOrder: 0,
    active: true,
  });
  const rec = (categoryCode: string, amount: number, status = "potential"): TaxRecord => ({
    ...meta(Math.random().toString(36)),
    year: 2026,
    categoryCode,
    description: "x",
    amount,
    date: "2026-05-01",
    status,
    expenseId: null,
    notes: "",
  });
  it("caps eligibility at the limit and reports what is left (the lifestyle example)", () => {
    const s = taxYearSummary(2026, [cat("lifestyle", 2500), cat("individual", 9000, true), cat("sports", 1000)], [rec("lifestyle", 1800, "confirmed")], []);
    const lifestyle = s.categories.find((c) => c.category.code === "lifestyle");
    expect(lifestyle).toMatchObject({ totalSpent: 1800, eligible: 1800, remaining: 700, utilised: 72, missingReceipts: 1 });
    expect(s.totalEligible).toBe(10800);
    expect(s.unused.map((u) => u.category.code)).toEqual(["sports"]);
  });
  it("does not count spending above the limit", () => {
    const s = taxYearSummary(2026, [cat("lifestyle", 2500)], [rec("lifestyle", 2000), rec("lifestyle", 1200)], []);
    expect(s.categories[0]).toMatchObject({ totalSpent: 3200, eligible: 2500, remaining: 0, overLimit: 700 });
  });
});

describe("notifications", () => {
  it("raises stable, de-duplicable alerts", () => {
    const data = dataset({
      incomes: [income({ date: "2026-11-25" })],
      commitments: [commitment({ id: "ins", name: "Insurance", amount: 2400, frequency: "annual", dueDate: "2026-12-30", reminderDays: 30 })],
      budgets: [{ ...meta("b"), category: "Shopping", amount: 100, notes: "" }],
      expenses: [expense({ amount: 150, category: "Shopping", date: "2026-12-02" })],
    });
    const first = buildNotifications(data, "2026-12-13");
    const second = buildNotifications(data, "2026-12-13");
    expect(first.map((n) => n.dedupeKey)).toEqual(second.map((n) => n.dedupeKey));
    expect(first.some((n) => n.type === "annual" && n.title.includes("Insurance"))).toBe(true);
    expect(first.some((n) => n.type === "budget" && n.severity === "critical")).toBe(true);
    expect(first.some((n) => n.type === "review" && n.dedupeKey === "review:2026-11")).toBe(true);
  });
});

describe("format", () => {
  it("formats ringgit", () => {
    expect(formatRM(1234.5)).toBe("RM 1,234.50");
    expect(formatRM(-50)).toBe("−RM 50.00");
    expect(formatRM(null)).toBe("—");
  });
});

describe("month in progress", () => {
  // Salary lands on the 25th: by mid-December only a small side income has been recorded.
  const data = dataset({
    incomes: [
      ...["2026-09", "2026-10", "2026-11"].map((m) => income({ amount: 10000, date: `${m}-25` })),
      income({ amount: 500, date: "2026-12-05" }),
    ],
    expenses: ["2026-09", "2026-10", "2026-11", "2026-12"].map((m) => expense({ amount: 3000, date: `${m}-10` })),
    commitments: [commitment({ amount: 2000, category: "House Installment" })],
  });

  it("averages the last complete months with income", () => {
    expect(typicalMonth(data, "2026-12")).toMatchObject({ income: 10000, months: 3 });
    expect(typicalMonth(data, "2026-12").savingsRate).toBeCloseTo(50);
  });
  it("treats the running month as pending until most income has arrived", () => {
    expect(isIncomePending(data, "2026-12", "2026-12-14")).toBe(true);
    expect(isIncomePending(data, "2026-12", "2026-12-31")).toBe(false); // month over: the record stands
    expect(isIncomePending(data, "2026-11", "2026-12-14")).toBe(false); // a past month is never pending
    expect(isIncomePending(data, "2026-12")).toBe(false); // no date supplied
  });
  it("measures ratios against typical income while pending, and recorded income otherwise", () => {
    const pending = overview(data, "2026-12", "2026-12-14");
    expect(pending.incomePending).toBe(true);
    expect(pending.committedShare).toBeCloseTo(20); // 2,000 of a typical 10,000 — not of the 500 recorded so far
    expect(pending.availableBalance).toBe(500 - 3000 - 2000); // the recorded figure itself is never altered
    expect(incomeBasis(data, "2026-12", "2026-12-14").amount).toBe(10000);
    expect(incomeBasis(data, "2026-11", "2026-12-14").amount).toBe(10000);
    expect(overview(data, "2026-12", "2026-12-31").committedShare).toBeCloseTo(400);
  });
  it("keeps the health score steady instead of collapsing mid-month", () => {
    const withToday = healthScore(data, "2026-12", "2026-12-14").score!;
    const lastMonth = healthScore(data, "2026-11").score!;
    const naive = healthScore(data, "2026-12").score!;
    expect(Math.abs(withToday - lastMonth)).toBeLessThanOrEqual(5);
    expect(naive).toBeLessThan(withToday);
  });
});

describe("tax suggestions", () => {
  const codes = ["medical", "lifestyle", "sports"];
  it("suggests a potential relief from the wording", () => {
    expect(suggestTaxCategory({ name: "Dental scaling", merchant: "Klinik Pergigian" }, codes)?.code).toBe("medical");
    expect(suggestTaxCategory({ name: "Badminton court rental" }, codes)?.code).toBe("sports");
  });
  it("does not mistake hospital parking for treatment", () => {
    expect(suggestTaxCategory({ name: "Hospital parking", category: "Toll & Parking" }, codes)).toBeNull();
  });
  it("only suggests categories configured for the year", () => {
    expect(suggestTaxCategory({ name: "Dental scaling" }, ["lifestyle"])).toBeNull();
  });
});

describe("pdf text", () => {
  it("swaps symbols the PDF font lacks for plain equivalents", () => {
    expect(pdfSafe("Income \u2212 total outflow")).toBe("Income - total outflow");
    expect(pdfSafe("RM\u00a02,400 \u2192 RM\u00a0200 \u2248 monthly")).toBe("RM 2,400 -> RM 200 ~ monthly");
  });
  it("keeps Malay and Western European text, dashes and quotes", () => {
    expect(pdfSafe("Klinik Ke\u015fihatan \u2014 caf\u00e9 \u201cA\u201d")).toBe("Klinik Ke?ihatan \u2014 caf\u00e9 \u201cA\u201d");
  });
});
