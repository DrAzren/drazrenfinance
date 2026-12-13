import { and, eq, ne } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { ApiError, json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { isDriveConnected } from "@/lib/server/drive";
import { pushReceiptToDrive } from "@/lib/server/receipts";

export const maxDuration = 300;

/** Sends every receipt that is not yet in Google Drive. Reports confirmed uploads and failures separately. */
export const POST = route(async () => {
  const user = await requireUser();
  if (!(await isDriveConnected(user.id))) throw new ApiError(400, "Google Drive is not connected.", "drive_not_connected");
  const db = await getDb();
  const pending = await db
    .select({ id: schema.receipts.id, name: schema.receipts.originalName })
    .from(schema.receipts)
    .where(and(eq(schema.receipts.userId, user.id), ne(schema.receipts.driveStatus, "uploaded")))
    .limit(100);
  let uploaded = 0;
  const failed: { id: string; name: string; message: string }[] = [];
  for (const item of pending) {
    try {
      const { drive } = await pushReceiptToDrive(user, item.id);
      if (drive.status === "uploaded") uploaded++;
      else failed.push({ id: item.id, name: item.name, message: drive.message ?? "Not uploaded" });
      if (drive.status === "not_connected") break; // the grant was lost mid-way
    } catch (err) {
      failed.push({ id: item.id, name: item.name, message: err instanceof ApiError ? err.message : "Upload failed" });
    }
  }
  return json({ attempted: pending.length, uploaded, failed });
});
