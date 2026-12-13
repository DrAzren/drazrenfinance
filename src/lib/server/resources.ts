import "server-only";
import { z } from "zod";
import { and, desc, eq, type SQL } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { getDb, schema, type DB } from "@/db";
import type { User } from "@/db/schema";
import { isISODate, todayISO, yearOf } from "@/lib/finance/dates";
import { round2 } from "@/lib/finance/format";
import { ApiError, nowIso } from "./api";
import { newId } from "./crypto";

// ── Field validators ────────────────────────────────────────────────────────
const text = (max = 200) => z.string().trim().max(max);
const requiredText = (max = 200) => z.string().trim().min(1, "Required").max(max);
const money = z
  .number({ error: "Enter an amount" })
  .finite()
  .min(0, "Amount cannot be negative")
  .max(1_000_000_000, "Amount is too large")
  .transform(round2);
const positiveMoney = money.refine((n) => n > 0, "Amount must be greater than zero");
const isoDate = z.string().refine(isISODate, "Enter a valid date");
const optionalDate = z
  .union([isoDate, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const taxStatus = z.enum(["potential", "confirmed", "needs_verification"]);

const incomeSchema = z.object({
  description: requiredText(),
  category: requiredText(80),
  amount: positiveMoney,
  date: isoDate,
  source: text().default(""),
  recurring: z.boolean().default(false),
  recurrence: z.enum(["weekly", "monthly", "yearly"]).default("monthly"),
  notes: text(2000).default(""),
});

const expenseSchema = z.object({
  name: requiredText(),
  amount: positiveMoney,
  category: requiredText(80),
  date: isoDate,
  paymentMethod: text(80).default(""),
  merchant: text().default(""),
  notes: text(2000).default(""),
  taxDeductible: z.boolean().default(false),
  taxCategoryCode: z
    .union([z.string().trim().max(80), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  taxStatus: taxStatus.default("potential"),
  recurring: z.boolean().default(false),
  recurrence: z.enum(["weekly", "monthly", "yearly"]).default("monthly"),
});

const commitmentSchema = z.object({
  name: requiredText(),
  category: requiredText(80),
  amount: positiveMoney,
  frequency: z.enum(["monthly", "quarterly", "semiannual", "annual", "once", "custom"]).default("monthly"),
  customMonths: z.union([z.number().int().min(1).max(120), z.null()]).optional().transform((v) => v ?? null),
  startDate: isoDate,
  dueDate: isoDate,
  endDate: optionalDate,
  paymentMethod: text(80).default(""),
  reminderEnabled: z.boolean().default(true),
  reminderDays: z.number().int().min(0).max(90).default(3),
  active: z.boolean().default(true),
  notes: text(2000).default(""),
});

const subscriptionSchema = z.object({
  name: requiredText(),
  provider: text().default(""),
  billingCycle: z.enum(["monthly", "quarterly", "annual"]).default("monthly"),
  price: positiveMoney,
  renewalDate: isoDate,
  startDate: optionalDate,
  cancelledDate: optionalDate,
  paymentMethod: text(80).default(""),
  category: text(80).default("Other"),
  status: z.enum(["active", "paused", "cancelled"]).default("active"),
  usage: z.enum(["daily", "weekly", "monthly", "rarely", "unknown"]).default("unknown"),
  notes: text(2000).default(""),
});

const paymentSchema = z.object({
  kind: z.enum(["commitment", "subscription"]),
  refId: requiredText(64),
  dueDate: isoDate,
  paidAt: isoDate.default(() => todayISO()),
  amount: money,
  note: text(500).default(""),
});

const budgetSchema = z.object({
  category: requiredText(80),
  amount: positiveMoney,
  notes: text(500).default(""),
});

const goalSchema = z.object({
  name: requiredText(),
  type: z.enum(["emergency", "holiday", "purchase", "car", "house", "investment", "education", "other"]).default("other"),
  targetAmount: positiveMoney,
  currentAmount: money.default(0),
  targetDate: optionalDate,
  monthlyContribution: money.default(0),
  notes: text(2000).default(""),
});

const goalContributionSchema = z.object({
  goalId: requiredText(64),
  /** Negative amounts record a withdrawal */
  amount: z.number().finite().min(-1_000_000_000).max(1_000_000_000).refine((n) => n !== 0, "Enter an amount").transform(round2),
  date: isoDate,
  note: text(500).default(""),
});

const taxCategorySchema = z.object({
  year: z.number().int().min(2000).max(2100),
  code: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers and underscores"),
  name: requiredText(),
  description: text(2000).default(""),
  limitAmount: z.union([money, z.null()]).optional().transform((v) => v ?? null),
  automatic: z.boolean().default(false),
  verified: z.boolean().default(false),
  sourceNote: text(1000).default(""),
  sortOrder: z.number().int().min(0).max(10000).default(500),
  active: z.boolean().default(true),
});

const taxRecordSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  categoryCode: requiredText(80),
  description: requiredText(),
  amount: positiveMoney,
  date: isoDate,
  status: taxStatus.default("potential"),
  notes: text(2000).default(""),
});

const categorySchema = z.object({
  kind: z.enum(["expense", "income", "commitment", "subscription"]),
  name: requiredText(60),
});

// ── Resource registry ───────────────────────────────────────────────────────
type Row = Record<string, unknown> & { id: string; userId: string };
type Ctx = { db: DB; user: User };

type Resource = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: SQLiteTable & { id: SQLiteColumn; userId: SQLiteColumn } & Record<string, any>;
  schema: z.ZodObject;
  order?: (t: Resource["table"]) => SQL[];
  /** Adjust validated input before it is written */
  prepare?: (ctx: Ctx, input: Record<string, unknown>, existing: Row | null) => Promise<Record<string, unknown>> | Record<string, unknown>;
  afterWrite?: (ctx: Ctx, row: Row, previous: Row | null) => Promise<void>;
  beforeDelete?: (ctx: Ctx, row: Row) => Promise<void>;
  /** Fields that cannot be changed after creation */
  immutable?: string[];
};

async function syncExpenseTaxRecord({ db, user }: Ctx, expense: Row) {
  const e = expense as unknown as schema.Expense;
  const existing = await db.query.taxRecords.findFirst({ where: eq(schema.taxRecords.expenseId, e.id) });
  if (!e.taxDeductible || !e.taxCategoryCode) {
    if (existing) await db.delete(schema.taxRecords).where(eq(schema.taxRecords.id, existing.id));
    return;
  }
  const values = {
    year: yearOf(e.date),
    categoryCode: e.taxCategoryCode,
    description: e.merchant ? `${e.name} — ${e.merchant}` : e.name,
    amount: e.amount,
    date: e.date,
    status: e.taxStatus,
    updatedAt: nowIso(),
  };
  if (existing) {
    await db.update(schema.taxRecords).set(values).where(eq(schema.taxRecords.id, existing.id));
  } else {
    await db.insert(schema.taxRecords).values({
      id: newId(),
      userId: user.id,
      createdAt: nowIso(),
      isDemo: e.isDemo,
      expenseId: e.id,
      notes: "",
      ...values,
    });
  }
}

export const RESOURCES: Record<string, Resource> = {
  incomes: {
    table: schema.incomes,
    schema: incomeSchema,
    order: (t) => [desc(t.date), desc(t.createdAt)],
  },
  expenses: {
    table: schema.expenses,
    schema: expenseSchema,
    order: (t) => [desc(t.date), desc(t.createdAt)],
    prepare: (_ctx, input) => {
      if (!input.taxDeductible) return { ...input, taxCategoryCode: null };
      return input;
    },
    afterWrite: (ctx, row) => syncExpenseTaxRecord(ctx, row),
    beforeDelete: async ({ db, user }, row) => {
      await db.delete(schema.taxRecords).where(and(eq(schema.taxRecords.userId, user.id), eq(schema.taxRecords.expenseId, row.id)));
      await db
        .update(schema.receipts)
        .set({ linkedType: null, linkedId: null, updatedAt: nowIso() })
        .where(and(eq(schema.receipts.userId, user.id), eq(schema.receipts.linkedType, "expense"), eq(schema.receipts.linkedId, row.id)));
    },
  },
  commitments: {
    table: schema.commitments,
    schema: commitmentSchema,
    order: (t) => [t.dueDate],
    prepare: (_ctx, input) => {
      if (input.frequency === "custom" && !input.customMonths) throw new ApiError(400, "Enter the number of months for a custom period");
      if (input.endDate && input.startDate && (input.endDate as string) < (input.startDate as string))
        throw new ApiError(400, "End date cannot be before the start date");
      return input.frequency === "custom" ? input : { ...input, customMonths: null };
    },
    beforeDelete: async ({ db, user }, row) => {
      await db
        .delete(schema.payments)
        .where(and(eq(schema.payments.userId, user.id), eq(schema.payments.kind, "commitment"), eq(schema.payments.refId, row.id)));
    },
  },
  subscriptions: {
    table: schema.subscriptions,
    schema: subscriptionSchema,
    order: (t) => [t.renewalDate],
    prepare: (_ctx, input, existing) => {
      const prev = existing as unknown as schema.Subscription | null;
      const status = (input.status as string | undefined) ?? prev?.status;
      if (status === "cancelled" && !input.cancelledDate && !prev?.cancelledDate) return { ...input, cancelledDate: todayISO() };
      if (status && status !== "cancelled" && "status" in input) return { ...input, cancelledDate: null };
      return input;
    },
    beforeDelete: async ({ db, user }, row) => {
      await db
        .delete(schema.payments)
        .where(and(eq(schema.payments.userId, user.id), eq(schema.payments.kind, "subscription"), eq(schema.payments.refId, row.id)));
    },
  },
  payments: {
    table: schema.payments,
    schema: paymentSchema,
    order: (t) => [desc(t.dueDate)],
    immutable: ["kind", "refId", "dueDate"],
  },
  budgets: {
    table: schema.budgets,
    schema: budgetSchema,
    order: (t) => [t.category],
  },
  goals: {
    table: schema.goals,
    schema: goalSchema,
    order: (t) => [t.createdAt],
    beforeDelete: async ({ db, user }, row) => {
      await db
        .delete(schema.goalContributions)
        .where(and(eq(schema.goalContributions.userId, user.id), eq(schema.goalContributions.goalId, row.id)));
    },
  },
  "goal-contributions": {
    table: schema.goalContributions,
    schema: goalContributionSchema,
    order: (t) => [desc(t.date), desc(t.createdAt)],
    immutable: ["goalId", "amount"],
    afterWrite: async ({ db, user }, row, previous) => {
      if (previous) return; // amount is immutable, nothing to adjust on edit
      const c = row as unknown as schema.GoalContribution;
      const goal = await db.query.goals.findFirst({ where: and(eq(schema.goals.id, c.goalId), eq(schema.goals.userId, user.id)) });
      if (!goal) throw new ApiError(404, "Goal not found");
      await db
        .update(schema.goals)
        .set({ currentAmount: round2(Math.max(0, goal.currentAmount + c.amount)), updatedAt: nowIso() })
        .where(eq(schema.goals.id, goal.id));
    },
    beforeDelete: async ({ db, user }, row) => {
      const c = row as unknown as schema.GoalContribution;
      const goal = await db.query.goals.findFirst({ where: and(eq(schema.goals.id, c.goalId), eq(schema.goals.userId, user.id)) });
      if (goal) {
        await db
          .update(schema.goals)
          .set({ currentAmount: round2(Math.max(0, goal.currentAmount - c.amount)), updatedAt: nowIso() })
          .where(eq(schema.goals.id, goal.id));
      }
    },
  },
  "tax-categories": {
    table: schema.taxCategories,
    schema: taxCategorySchema,
    order: (t) => [t.year, t.sortOrder],
    immutable: ["year", "code"],
    beforeDelete: async ({ db, user }, row) => {
      const c = row as unknown as schema.TaxCategory;
      const used = await db.query.taxRecords.findFirst({
        where: and(eq(schema.taxRecords.userId, user.id), eq(schema.taxRecords.year, c.year), eq(schema.taxRecords.categoryCode, c.code)),
      });
      if (used) throw new ApiError(409, "This category has records. Move or delete them first, or deactivate the category instead.");
    },
  },
  "tax-records": {
    table: schema.taxRecords,
    schema: taxRecordSchema,
    order: (t) => [desc(t.date), desc(t.createdAt)],
    afterWrite: async ({ db, user }, row, previous) => {
      // A record that mirrors an expense writes its category and status back to that expense.
      const r = row as unknown as schema.TaxRecord;
      if (!previous || !r.expenseId) return;
      await db
        .update(schema.expenses)
        .set({ taxCategoryCode: r.categoryCode, taxStatus: r.status, updatedAt: nowIso() })
        .where(and(eq(schema.expenses.id, r.expenseId), eq(schema.expenses.userId, user.id)));
    },
    beforeDelete: async ({ db, user }, row) => {
      const r = row as unknown as schema.TaxRecord;
      if (r.expenseId) {
        await db
          .update(schema.expenses)
          .set({ taxDeductible: false, taxCategoryCode: null, updatedAt: nowIso() })
          .where(and(eq(schema.expenses.id, r.expenseId), eq(schema.expenses.userId, user.id)));
      }
      await db
        .update(schema.receipts)
        .set({ linkedType: null, linkedId: null, updatedAt: nowIso() })
        .where(and(eq(schema.receipts.userId, user.id), eq(schema.receipts.linkedType, "tax"), eq(schema.receipts.linkedId, row.id)));
    },
  },
  categories: {
    table: schema.categories,
    schema: categorySchema,
    order: (t) => [t.kind, t.name],
  },
};

export function getResource(name: string): Resource {
  const r = RESOURCES[name];
  if (!r) throw new ApiError(404, "Unknown resource");
  return r;
}

function isUniqueViolation(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.message} ${(err as { code?: string }).code ?? ""}` : "";
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : "";
  return /UNIQUE constraint|SQLITE_CONSTRAINT/i.test(`${msg} ${cause}`);
}

export async function listRows(name: string, user: User): Promise<Row[]> {
  const r = getResource(name);
  const db = await getDb();
  const q = db.select().from(r.table).where(eq(r.table.userId, user.id));
  return (await (r.order ? q.orderBy(...r.order(r.table)) : q)) as Row[];
}

export async function createRow(name: string, user: User, body: unknown, opts: { isDemo?: boolean } = {}): Promise<Row> {
  const r = getResource(name);
  const db = await getDb();
  const ctx = { db, user };
  let input = r.schema.parse(body) as Record<string, unknown>;
  if (r.prepare) input = await r.prepare(ctx, input, null);
  const now = nowIso();
  const row = { ...input, id: newId(), userId: user.id, createdAt: now, updatedAt: now, isDemo: opts.isDemo ?? false } as Row;
  try {
    await db.insert(r.table).values(row);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError(409, "An entry like this already exists.");
    throw err;
  }
  if (r.afterWrite) await r.afterWrite(ctx, row, null);
  return row;
}

export async function updateRow(name: string, user: User, id: string, body: unknown): Promise<Row> {
  const r = getResource(name);
  const db = await getDb();
  const ctx = { db, user };
  const [existing] = (await db
    .select()
    .from(r.table)
    .where(and(eq(r.table.id, id), eq(r.table.userId, user.id)))) as Row[];
  if (!existing) throw new ApiError(404, "Not found");
  let input = r.schema.partial().parse(body) as Record<string, unknown>;
  // zod applies defaults for missing keys on partial schemas only when the key is present — strip undefined
  input = Object.fromEntries(Object.entries(input).filter(([k, v]) => v !== undefined && k in (body as object)));
  for (const key of r.immutable ?? []) delete input[key];
  if (r.prepare) input = await r.prepare(ctx, input, existing);
  const row = { ...existing, ...input, updatedAt: nowIso() } as Row;
  try {
    await db
      .update(r.table)
      .set({ ...input, updatedAt: row.updatedAt })
      .where(and(eq(r.table.id, id), eq(r.table.userId, user.id)));
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError(409, "An entry like this already exists.");
    throw err;
  }
  if (r.afterWrite) await r.afterWrite(ctx, row, existing);
  return row;
}

export async function deleteRow(name: string, user: User, id: string): Promise<void> {
  const r = getResource(name);
  const db = await getDb();
  const [existing] = (await db
    .select()
    .from(r.table)
    .where(and(eq(r.table.id, id), eq(r.table.userId, user.id)))) as Row[];
  if (!existing) throw new ApiError(404, "Not found");
  if (r.beforeDelete) await r.beforeDelete({ db, user }, existing);
  await db.delete(r.table).where(and(eq(r.table.id, id), eq(r.table.userId, user.id)));
}
