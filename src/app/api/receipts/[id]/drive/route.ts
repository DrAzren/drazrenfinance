import { json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { pushReceiptToDrive } from "@/lib/server/receipts";

export const maxDuration = 300;

/** Sends (or retries sending) one receipt to Google Drive and returns the confirmed status. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await requireUser();
  return json(await pushReceiptToDrive(user, id));
});
