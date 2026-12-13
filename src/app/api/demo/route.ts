import { json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { loadDemoData, removeDemoData } from "@/lib/server/seed";

/** Loads the sample profile. Rows are flagged as demo data and never mixed up with real records. */
export const POST = route(async () => {
  const user = await requireUser();
  await loadDemoData(user);
  return json({ ok: true });
});

/** Removes every demo row, leaving real data untouched. */
export const DELETE = route(async () => {
  const user = await requireUser();
  await removeDemoData(user);
  return json({ ok: true });
});
