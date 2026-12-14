import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Commitment, User } from "@/db/schema";
import { defaultTaxCategories } from "@/lib/tax-defaults";
import { addDays, addMonths, addMonthsYM, monthEnd, todayISO, ymOf, yearOf } from "@/lib/finance/dates";
import { round2 } from "@/lib/finance/format";
import { commitmentOccurrences } from "@/lib/finance/recurrence";
import { nowIso } from "./api";
import { newId } from "./crypto";

/**
 * Creates the relief categories for an assessment year if it has none yet.
 * `copyFrom` clones the user's own (possibly edited) categories from another year instead of the built-in defaults.
 */
export async function seedTaxYear(user: User, year: number, copyFrom?: number): Promise<number> {
  const db = await getDb();
  const existing = await db
    .select({ id: schema.taxCategories.id })
    .from(schema.taxCategories)
    .where(and(eq(schema.taxCategories.userId, user.id), eq(schema.taxCategories.year, year)))
    .limit(1);
  if (existing.length) return 0;
  const now = nowIso();
  const common = { userId: user.id, year, createdAt: now, updatedAt: now, isDemo: false, active: true, verified: false };
  if (copyFrom) {
    const source = await db
      .select()
      .from(schema.taxCategories)
      .where(and(eq(schema.taxCategories.userId, user.id), eq(schema.taxCategories.year, copyFrom)));
    if (source.length) {
      await db.insert(schema.taxCategories).values(
        source.map((c) => ({
          ...common,
          id: newId(),
          code: c.code,
          name: c.name,
          description: c.description,
          limitAmount: c.limitAmount,
          automatic: c.automatic,
          sortOrder: c.sortOrder,
          active: c.active,
          sourceNote: `Copied from YA ${copyFrom}. Verify the limit for YA ${year} before filing.`,
        })),
      );
      return source.length;
    }
  }
  const defaults = defaultTaxCategories(year);
  await db.insert(schema.taxCategories).values(
    defaults.map((c, i) => ({ ...common, id: newId(), ...c, sortOrder: (i + 1) * 10 })),
  );
  return defaults.length;
}

// ── Demo data ───────────────────────────────────────────────────────────────

/** Deterministic pseudo-random generator so the demo looks the same every time it is loaded. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export async function hasDemoData(user: User): Promise<boolean> {
  const db = await getDb();
  const rows = await db
    .select({ id: schema.expenses.id })
    .from(schema.expenses)
    .where(and(eq(schema.expenses.userId, user.id), eq(schema.expenses.isDemo, true)))
    .limit(1);
  if (rows.length) return true;
  const c = await db
    .select({ id: schema.commitments.id })
    .from(schema.commitments)
    .where(and(eq(schema.commitments.userId, user.id), eq(schema.commitments.isDemo, true)))
    .limit(1);
  return c.length > 0;
}

const DEMO_TABLES = [
  schema.incomes,
  schema.expenses,
  schema.commitments,
  schema.subscriptions,
  schema.payments,
  schema.budgets,
  schema.goals,
  schema.goalContributions,
  schema.taxRecords,
  schema.notifications,
  schema.aiInsights,
] as const;

/** Removes every row created by the demo loader. Real data is never touched. */
export async function removeDemoData(user: User): Promise<void> {
  const db = await getDb();
  for (const table of DEMO_TABLES) {
    await db.delete(table).where(and(eq(table.userId, user.id), eq(table.isDemo, true)));
  }
  // Notifications raised from demo rows are regenerated from real data on the next load.
  await db.delete(schema.notifications).where(eq(schema.notifications.userId, user.id));
}

/** Loads a realistic sample profile (a Malaysian doctor with clinic income) spanning the last 8 months. */
export async function loadDemoData(user: User): Promise<void> {
  await removeDemoData(user);
  const db = await getDb();
  const today = todayISO();
  const ym = ymOf(today);
  const rand = rng(20261213);
  const now = nowIso();
  const meta = () => ({ id: newId(), userId: user.id, createdAt: now, updatedAt: now, isDemo: true });
  const day = (month: string, d: number) => {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const end = monthEnd(month);
    return date > end ? end : date;
  };
  const months = Array.from({ length: 8 }, (_, i) => addMonthsYM(ym, -(7 - i)));

  // Income
  const incomes: (typeof schema.incomes.$inferInsert)[] = [];
  for (const m of months) {
    const push = (description: string, category: string, amount: number, d: number, source: string) => {
      const date = day(m, d);
      if (date > today) return;
      incomes.push({ ...meta(), description, category, amount: round2(amount), date, source, recurring: false, recurrence: "monthly", notes: "" });
    };
    push("Monthly salary", "Salary", 14500, 25, "Hospital Pakar Damansara");
    push("Locum clinic sessions", "Clinic Income", 2800 + Math.round(rand() * 14) * 100, 28, "Klinik Mediviron");
    if (rand() > 0.45) push("Specialist teleconsultation", "Professional Consultation", 600 + Math.round(rand() * 12) * 50, 15, "DoctorOnCall");
    if (rand() > 0.75) push("CME conference talk", "Speaking Engagements", 1500, 18, "Malaysian Medical Association");
    if (m.endsWith("-06") || m.endsWith("-12")) push("Book royalties (half-year)", "Book Royalties", 1240, 10, "MPH Publishing");
  }

  // Expenses
  const merchants: Record<string, [string, number, number, number][]> = {
    // category: [merchant, min, max, times per month]
    "Food & Beverage": [
      ["Village Park Nasi Lemak", 18, 45, 4],
      ["ZUS Coffee", 9, 22, 6],
      ["Din Tai Fung", 90, 210, 1],
      ["GrabFood", 22, 60, 5],
    ],
    Groceries: [
      ["Jaya Grocer", 120, 380, 3],
      ["Village Grocer", 80, 240, 2],
    ],
    Petrol: [["Petronas", 70, 130, 4]],
    "Toll & Parking": [
      ["Touch 'n Go reload", 50, 100, 2],
      ["Hospital parking", 6, 15, 6],
    ],
    Shopping: [
      ["Uniqlo", 90, 320, 1],
      ["Shopee", 30, 260, 3],
    ],
    Entertainment: [
      ["GSC Cinemas", 36, 80, 1],
      ["Weekend outing", 60, 220, 1],
    ],
    "Children's Expenses": [
      ["Tuition centre", 280, 280, 1],
      ["Swimming lessons", 180, 180, 1],
    ],
    Family: [["Parents' monthly allowance", 800, 800, 1]],
    Healthcare: [["Guardian Pharmacy", 25, 120, 1]],
    "Personal Care": [["Barber / salon", 35, 120, 1]],
  };
  const methods = ["Credit Card", "Debit Card", "DuitNow / QR", "E-Wallet", "Online Banking (FPX)"];
  const expenses: (typeof schema.expenses.$inferInsert)[] = [];
  const addExpense = (
    name: string,
    category: string,
    amount: number,
    date: string,
    merchant: string,
    tax?: { code: string; status: "potential" | "confirmed" | "needs_verification" },
  ) => {
    if (date > today) return;
    expenses.push({
      ...meta(),
      name,
      amount: round2(amount),
      category,
      date,
      paymentMethod: methods[Math.floor(rand() * methods.length)],
      merchant,
      notes: "",
      taxDeductible: Boolean(tax),
      taxCategoryCode: tax?.code ?? null,
      taxStatus: tax?.status ?? "potential",
      recurring: false,
      recurrence: "monthly",
    });
  };
  for (const m of months) {
    const isCurrent = m === ym;
    for (const [category, list] of Object.entries(merchants)) {
      for (const [merchant, min, max, times] of list) {
        for (let i = 0; i < times; i++) {
          const d = 1 + Math.floor(rand() * 28);
          const amount = min + rand() * (max - min);
          addExpense(merchant, category, amount, day(m, d), merchant);
        }
      }
    }
    // A deliberately heavy shopping month to show unusual-spending detection
    if (isCurrent) addExpense("Year-end sale — home appliances", "Shopping", 2350, day(m, Math.min(8, Number(today.slice(8, 10)))), "Harvey Norman");
  }
  // Tax-relevant expenses in the current year
  const y = yearOf(today);
  const inYear = (mm: number, dd: number) => `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  addExpense("Medical textbooks", "Education", 640, inYear(3, 12), "Kinokuniya", { code: "lifestyle", status: "confirmed" });
  addExpense("iPad for clinical notes", "Shopping", 1860, inYear(5, 20), "Machines", { code: "lifestyle", status: "potential" });
  addExpense("Badminton racquet and court fees", "Entertainment", 420, inYear(6, 8), "Sports Direct", { code: "sports", status: "confirmed" });
  addExpense("Full medical check-up", "Healthcare", 880, inYear(7, 14), "Sunway Medical Centre", { code: "medical", status: "confirmed" });
  addExpense("Dental scaling and filling", "Healthcare", 450, inYear(9, 3), "Tiew Dental", { code: "medical", status: "potential" });
  addExpense("Mother's physiotherapy sessions", "Family", 1500, inYear(8, 21), "Pantai Hospital", { code: "parents_medical", status: "needs_verification" });
  addExpense("Kindergarten fees (term 2)", "Children's Expenses", 2400, inYear(7, 1), "Tadika Seri Soka", { code: "childcare", status: "confirmed" });
  addExpense("Masters in Health Management — semester fees", "Education", 4200, inYear(2, 15), "Universiti Malaya", { code: "education_self", status: "confirmed" });

  // Commitments
  const nextOn = (d: number) => {
    const candidate = day(ym, d);
    return candidate;
  };
  // Recurring items start with the sample history, so earlier months stay empty rather than showing outflows with no income.
  const start = `${months[0]}-01`;
  const commitments: (typeof schema.commitments.$inferInsert)[] = [
    { name: "House installment — Maybank", category: "House Installment", amount: 3200, frequency: "monthly", dueDate: nextOn(1), method: "Auto Debit" },
    { name: "Car installment — Honda CR-V", category: "Car Installment", amount: 1450, frequency: "monthly", dueDate: nextOn(5), method: "Auto Debit" },
    { name: "Credit card — minimum plan", category: "Credit Card", amount: 600, frequency: "monthly", dueDate: nextOn(18), method: "Online Banking (FPX)" },
    { name: "Unifi fibre 500Mbps", category: "Internet", amount: 159, frequency: "monthly", dueDate: nextOn(12), method: "Credit Card" },
    { name: "Postpaid mobile (2 lines)", category: "Mobile Phone", amount: 176, frequency: "monthly", dueDate: nextOn(20), method: "Credit Card" },
    { name: "TNB electricity", category: "Electricity", amount: 310, frequency: "monthly", dueDate: nextOn(22), method: "Online Banking (FPX)" },
    { name: "Air Selangor", category: "Water", amount: 48, frequency: "monthly", dueDate: nextOn(22), method: "Online Banking (FPX)" },
    { name: "Kindergarten fees", category: "School Fees", amount: 2400, frequency: "quarterly", dueDate: addMonths(day(ym, 1), 1), method: "Online Banking (FPX)" },
    { name: "Life insurance — Great Eastern", category: "Insurance", amount: 2400, frequency: "annual", dueDate: addDays(today, 24), method: "Credit Card" },
    { name: "Medical card — AIA", category: "Medical Card", amount: 3840, frequency: "annual", dueDate: addMonths(today, 4), method: "Credit Card" },
    { name: "Road tax and car insurance", category: "Road Tax & Car Insurance", amount: 2150, frequency: "annual", dueDate: addMonths(today, 7), method: "Online Banking (FPX)" },
    { name: "MMC annual practising certificate", category: "Professional Memberships", amount: 150, frequency: "annual", dueDate: addDays(today, 16), method: "Online Banking (FPX)" },
    { name: "Medical indemnity — MPS", category: "Professional Memberships", amount: 4600, frequency: "annual", dueDate: addMonths(today, 2), method: "Credit Card" },
    { name: "Gym membership", category: "Gym Membership", amount: 780, frequency: "semiannual", dueDate: addMonths(today, 3), method: "Credit Card" },
  ].map((c) => ({
    ...meta(),
    name: c.name,
    category: c.category,
    amount: c.amount,
    frequency: c.frequency,
    customMonths: null,
    startDate: start,
    dueDate: c.dueDate,
    endDate: null,
    paymentMethod: c.method,
    reminderEnabled: true,
    reminderDays: c.frequency === "monthly" ? 3 : 30,
    active: true,
    notes: "",
    // Created "before" this month so due dates earlier this month show as overdue unless paid
    createdAt: `${addMonthsYM(ym, -8)}-01T00:00:00.000Z`,
  }));

  // Settle the most recent occurrence of each commitment unless it fell due in the last 3 days,
  // so the preview shows a realistic mix of paid, due-soon and just-overdue items.
  const payments: (typeof schema.payments.$inferInsert)[] = [];
  for (const c of commitments) {
    const past = commitmentOccurrences(c as Commitment, addMonths(today, -13), addDays(today, -3));
    const last = past[past.length - 1];
    if (last) payments.push({ ...meta(), kind: "commitment", refId: c.id as string, dueDate: last, paidAt: last, amount: c.amount, note: "" });
  }

  // Subscriptions
  const subs: (typeof schema.subscriptions.$inferInsert)[] = [
    { name: "ChatGPT Plus", provider: "OpenAI", cycle: "monthly", price: 94.9, cat: "AI Tools", usage: "weekly", d: 6 },
    { name: "Claude Pro", provider: "Anthropic", cycle: "monthly", price: 94.9, cat: "AI Tools", usage: "daily", d: 14 },
    { name: "Adobe Creative Cloud", provider: "Adobe", cycle: "monthly", price: 249, cat: "Design", usage: "rarely", d: 9 },
    { name: "Canva Pro", provider: "Canva", cycle: "annual", price: 469, cat: "Design", usage: "weekly", d: 40 },
    { name: "Google One 2TB", provider: "Google", cycle: "annual", price: 419.9, cat: "Cloud Storage", usage: "daily", d: 75 },
    { name: "iCloud+ 200GB", provider: "Apple", cycle: "monthly", price: 12.9, cat: "Cloud Storage", usage: "daily", d: 21 },
    { name: "Netflix Premium", provider: "Netflix", cycle: "monthly", price: 62.9, cat: "Streaming Video", usage: "weekly", d: 3 },
    { name: "Spotify Family", provider: "Spotify", cycle: "monthly", price: 25.9, cat: "Music", usage: "daily", d: 27 },
    { name: "UpToDate", provider: "Wolters Kluwer", cycle: "annual", price: 2390, cat: "Software", usage: "daily", d: 130 },
    { name: "Disney+ Hotstar", provider: "Disney", cycle: "annual", price: 329, cat: "Streaming Video", usage: "rarely", d: 55 },
  ].map((s) => ({
    ...meta(),
    name: s.name,
    provider: s.provider,
    billingCycle: s.cycle,
    price: s.price,
    renewalDate: addDays(today, s.d),
    startDate: start,
    cancelledDate: null,
    paymentMethod: "Credit Card",
    category: s.cat,
    status: "active",
    usage: s.usage,
    notes: "",
  }));

  // Budgets
  const budgets: (typeof schema.budgets.$inferInsert)[] = [
    ["Food & Beverage", 1000],
    ["Groceries", 900],
    ["Shopping", 500],
    ["Petrol", 400],
    ["Entertainment", 300],
    ["Family", 1000],
    ["Children's Expenses", 600],
  ].map(([category, amount]) => ({ ...meta(), category: category as string, amount: amount as number, notes: "" }));

  // Goals
  const goalDefs = [
    { name: "Emergency fund", type: "emergency", target: 60000, current: 31500, date: addMonths(today, 14), monthly: 2000 },
    { name: "Family holiday — Japan", type: "holiday", target: 18000, current: 6400, date: addMonths(today, 8), monthly: 1200 },
    { name: 'MacBook Pro 14"', type: "purchase", target: 8000, current: 2500, date: addMonths(today, 5), monthly: 800 },
    { name: "Children's education fund", type: "education", target: 150000, current: 22000, date: addMonths(today, 120), monthly: 1000 },
  ];
  const goals: (typeof schema.goals.$inferInsert)[] = goalDefs.map((g) => ({
    ...meta(),
    name: g.name,
    type: g.type,
    targetAmount: g.target,
    currentAmount: g.current,
    targetDate: g.date,
    monthlyContribution: g.monthly,
    notes: "",
  }));
  const contributions: (typeof schema.goalContributions.$inferInsert)[] = [];
  for (const g of goals) {
    for (let i = 5; i >= 0; i--) {
      contributions.push({ ...meta(), goalId: g.id as string, amount: g.monthlyContribution as number, date: day(addMonthsYM(ym, -i), 26) > today ? today : day(addMonthsYM(ym, -i), 26), note: "Monthly transfer" });
    }
  }

  // Tax records: mirror tagged expenses + statement-based reliefs
  const taxRecords: (typeof schema.taxRecords.$inferInsert)[] = expenses
    .filter((e) => e.taxDeductible && e.taxCategoryCode)
    .map((e) => ({
      ...meta(),
      year: yearOf(e.date),
      categoryCode: e.taxCategoryCode as string,
      description: `${e.name} — ${e.merchant}`,
      amount: e.amount,
      date: e.date,
      status: e.taxStatus as string,
      expenseId: e.id as string,
      notes: "",
    }));
  const statement = (code: string, description: string, amount: number, status = "confirmed") =>
    taxRecords.push({ ...meta(), year: y, categoryCode: code, description, amount, date: inYear(11, 30), status, expenseId: null, notes: "From annual statement" });
  statement("epf", "EPF employee contributions (per payslips)", 4000);
  statement("life_insurance", "Great Eastern life policy premium", 2400);
  statement("medical_education_insurance", "AIA medical card premium", 3840, "potential");
  statement("socso", "SOCSO and EIS contributions", 350);
  statement("prs", "PRS contribution — Public Mutual", 1500);
  statement("sspn", "SSPN Prime net deposit", 3000, "potential");
  statement("children", "2 children under 18 (2 × RM2,000)", 4000);

  const insertAll = async <T extends (typeof DEMO_TABLES)[number]>(table: T, rows: T["$inferInsert"][]) => {
    for (let i = 0; i < rows.length; i += 80) await db.insert(table).values(rows.slice(i, i + 80) as never).onConflictDoNothing();
  };
  await insertAll(schema.incomes, incomes);
  await insertAll(schema.expenses, expenses);
  await insertAll(schema.commitments, commitments);
  await insertAll(schema.payments, payments);
  await insertAll(schema.subscriptions, subs);
  await insertAll(schema.budgets, budgets);
  await insertAll(schema.goals, goals);
  await insertAll(schema.goalContributions, contributions);
  await insertAll(schema.taxRecords, taxRecords);
}
