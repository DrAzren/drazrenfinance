import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { parseSettings } from "@/lib/settings";
import { todayISO } from "@/lib/finance/dates";
import { recurringDates } from "@/lib/finance/recurrence";
import { buildNotifications } from "@/lib/finance/notifications";
import type { Dataset } from "@/lib/finance/summary";
import { nowIso } from "./api";
import { newId } from "./crypto";

/** Loads every record the calculation engine needs for one user. */
export async function loadDataset(user: User): Promise<Dataset> {
  const db = await getDb();
  const own = <T extends { userId: unknown }>(t: T) => eq(t.userId as never, user.id);
  const [incomes, expenses, commitments, subscriptions, payments, budgets, goals, goalContributions, taxCategories, taxRecords, receipts] =
    await Promise.all([
      db.select().from(schema.incomes).where(own(schema.incomes)).orderBy(desc(schema.incomes.date), desc(schema.incomes.createdAt)),
      db.select().from(schema.expenses).where(own(schema.expenses)).orderBy(desc(schema.expenses.date), desc(schema.expenses.createdAt)),
      db.select().from(schema.commitments).where(own(schema.commitments)).orderBy(schema.commitments.dueDate),
      db.select().from(schema.subscriptions).where(own(schema.subscriptions)).orderBy(schema.subscriptions.name),
      db.select().from(schema.payments).where(own(schema.payments)).orderBy(desc(schema.payments.dueDate)),
      db.select().from(schema.budgets).where(own(schema.budgets)).orderBy(schema.budgets.category),
      db.select().from(schema.goals).where(own(schema.goals)).orderBy(schema.goals.createdAt),
      db.select().from(schema.goalContributions).where(own(schema.goalContributions)).orderBy(desc(schema.goalContributions.date)),
      db.select().from(schema.taxCategories).where(own(schema.taxCategories)).orderBy(schema.taxCategories.year, schema.taxCategories.sortOrder),
      db.select().from(schema.taxRecords).where(own(schema.taxRecords)).orderBy(desc(schema.taxRecords.date)),
      db.select().from(schema.receipts).where(own(schema.receipts)).orderBy(desc(schema.receipts.createdAt)),
    ]);
  return {
    incomes,
    expenses,
    commitments,
    subscriptions,
    payments,
    budgets,
    goals,
    goalContributions,
    taxCategories,
    taxRecords,
    receipts,
    settings: parseSettings(user.settings),
  };
}

/**
 * Posts the occurrences of recurring incomes and expenses that have fallen due since they were last posted.
 * Idempotent: an occurrence is identified by (template id, date) and is never posted twice.
 */
export async function postRecurringTransactions(user: User): Promise<number> {
  const db = await getDb();
  const today = todayISO();
  let created = 0;

  const incomeTemplates = await db
    .select()
    .from(schema.incomes)
    .where(and(eq(schema.incomes.userId, user.id), eq(schema.incomes.recurring, true), isNull(schema.incomes.recurringParentId)));
  if (incomeTemplates.length) {
    const children = await db
      .select({ parent: schema.incomes.recurringParentId, date: schema.incomes.date })
      .from(schema.incomes)
      .where(and(eq(schema.incomes.userId, user.id), inArray(schema.incomes.recurringParentId, incomeTemplates.map((t) => t.id))));
    const seen = new Set(children.map((c) => `${c.parent}:${c.date}`));
    for (const t of incomeTemplates) {
      for (const date of recurringDates(t.date, t.recurrence, today)) {
        if (seen.has(`${t.id}:${date}`)) continue;
        const now = nowIso();
        await db.insert(schema.incomes).values({ ...t, id: newId(), date, recurring: false, recurringParentId: t.id, createdAt: now, updatedAt: now });
        created++;
      }
    }
  }

  const expenseTemplates = await db
    .select()
    .from(schema.expenses)
    .where(and(eq(schema.expenses.userId, user.id), eq(schema.expenses.recurring, true), isNull(schema.expenses.recurringParentId)));
  if (expenseTemplates.length) {
    const children = await db
      .select({ parent: schema.expenses.recurringParentId, date: schema.expenses.date })
      .from(schema.expenses)
      .where(and(eq(schema.expenses.userId, user.id), inArray(schema.expenses.recurringParentId, expenseTemplates.map((t) => t.id))));
    const seen = new Set(children.map((c) => `${c.parent}:${c.date}`));
    for (const t of expenseTemplates) {
      for (const date of recurringDates(t.date, t.recurrence, today)) {
        if (seen.has(`${t.id}:${date}`)) continue;
        const now = nowIso();
        // Auto-posted copies are not tagged for tax relief automatically — each claim needs its own receipt.
        await db.insert(schema.expenses).values({
          ...t,
          id: newId(),
          date,
          recurring: false,
          recurringParentId: t.id,
          taxDeductible: false,
          taxCategoryCode: null,
          createdAt: now,
          updatedAt: now,
        });
        created++;
      }
    }
  }
  return created;
}

/** Stores any newly triggered notifications and returns the user's current (undismissed) list. */
export async function syncNotifications(user: User, data: Dataset) {
  const db = await getDb();
  const drafts = buildNotifications(data, todayISO());
  if (drafts.length) {
    const now = nowIso();
    await db
      .insert(schema.notifications)
      .values(drafts.map((d) => ({ ...d, id: newId(), userId: user.id, createdAt: now, updatedAt: now })))
      .onConflictDoNothing({ target: [schema.notifications.userId, schema.notifications.dedupeKey] });
  }
  return db
    .select()
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.dismissedAt)))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(100);
}
