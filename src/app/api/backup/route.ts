import { eq, getTableColumns } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, nowIso, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { newId } from "@/lib/server/crypto";
import { parseSettings } from "@/lib/settings";
import { todayISO } from "@/lib/finance/dates";

/** Tables included in a backup. Credentials (vault) and receipt files are deliberately excluded. */
const TABLES = {
  incomes: schema.incomes,
  expenses: schema.expenses,
  commitments: schema.commitments,
  subscriptions: schema.subscriptions,
  payments: schema.payments,
  budgets: schema.budgets,
  goals: schema.goals,
  goalContributions: schema.goalContributions,
  taxCategories: schema.taxCategories,
  taxRecords: schema.taxRecords,
  categories: schema.categories,
  aiInsights: schema.aiInsights,
} as const;

const FORMAT = "dr-azren-finance-backup";

/** Downloads a complete JSON backup of the signed-in user's financial records. */
export const GET = route(async () => {
  const user = await requireUser();
  const db = await getDb();
  const tables: Record<string, unknown[]> = {};
  for (const [name, table] of Object.entries(TABLES)) {
    tables[name] = await db.select().from(table).where(eq(table.userId, user.id));
  }
  const payload = {
    format: FORMAT,
    version: 1,
    exportedAt: nowIso(),
    profile: { name: user.name, email: user.email, settings: parseSettings(user.settings) },
    tables,
    note: "Receipt files and integration credentials are not included in this backup.",
  };
  const stamp = todayISO();
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="dr-azren-finance-backup-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
});

/**
 * Restores a backup, REPLACING the current financial records.
 * Only known columns are written and every row is re-owned by the signed-in user.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = (await readJson(req)) as { format?: string; version?: number; tables?: Record<string, unknown> };
  if (body?.format !== FORMAT || typeof body.tables !== "object" || body.tables === null) {
    throw new ApiError(400, "This file is not a DR AZREN FINANCE backup.");
  }
  const db = await getDb();
  const now = nowIso();
  const counts: Record<string, number> = {};

  const prepared: { table: (typeof TABLES)[keyof typeof TABLES]; rows: Record<string, unknown>[]; name: string }[] = [];
  for (const [name, table] of Object.entries(TABLES)) {
    const incoming = body.tables[name];
    if (incoming === undefined) continue;
    if (!Array.isArray(incoming)) throw new ApiError(400, `Backup section "${name}" is malformed.`);
    if (incoming.length > 200_000) throw new ApiError(400, `Backup section "${name}" is too large.`);
    const columns = Object.keys(getTableColumns(table));
    const rows = incoming.map((raw) => {
      if (typeof raw !== "object" || raw === null) throw new ApiError(400, `Backup section "${name}" contains an invalid row.`);
      const row: Record<string, unknown> = {};
      for (const col of columns) if (col in raw) row[col] = (raw as Record<string, unknown>)[col];
      row.userId = user.id;
      row.id = typeof row.id === "string" && row.id ? row.id : newId();
      row.createdAt = typeof row.createdAt === "string" ? row.createdAt : now;
      row.updatedAt = typeof row.updatedAt === "string" ? row.updatedAt : now;
      return row;
    });
    prepared.push({ table, rows, name });
  }
  if (!prepared.length) throw new ApiError(400, "The backup contains no data.");

  try {
    await db.transaction(async (tx) => {
      for (const { table } of prepared) await tx.delete(table).where(eq(table.userId, user.id));
      await tx.delete(schema.notifications).where(eq(schema.notifications.userId, user.id));
      for (const { table, rows, name } of prepared) {
        for (let i = 0; i < rows.length; i += 50) await tx.insert(table).values(rows.slice(i, i + 50) as never);
        counts[name] = rows.length;
      }
    });
  } catch (err) {
    console.error("[backup] restore failed", err);
    throw new ApiError(400, "The backup could not be restored — it may be damaged or from an incompatible version. Nothing was changed.");
  }
  return json({ ok: true, counts });
});
