import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { json, route } from "@/lib/server/api";
import { publicUser, requireUser } from "@/lib/server/auth";
import { loadDataset, postRecurringTransactions, syncNotifications } from "@/lib/server/dataset";
import { integrationStatus } from "@/lib/server/integrations";
import { hasDemoData } from "@/lib/server/seed";
import { todayISO } from "@/lib/finance/dates";

/**
 * Everything the app needs in one round trip. Before answering it posts any recurring
 * transactions that have fallen due and records newly triggered notifications, so the
 * client is always looking at a synchronised picture.
 */
export const GET = route(async (req) => {
  const user = await requireUser();
  await postRecurringTransactions(user);
  const data = await loadDataset(user);
  const db = await getDb();
  const [notifications, categories, integrations, demo] = await Promise.all([
    syncNotifications(user, data),
    db.select().from(schema.categories).where(eq(schema.categories.userId, user.id)).orderBy(schema.categories.name),
    integrationStatus(user.id, req),
    hasDemoData(user),
  ]);
  return json({
    user: publicUser(user),
    today: todayISO(),
    data,
    notifications,
    categories,
    integrations,
    hasDemoData: demo,
  });
});
