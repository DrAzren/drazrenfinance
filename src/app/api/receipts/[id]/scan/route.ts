import { json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { rescanReceipt } from "@/lib/server/receipts";

export const maxDuration = 300;

/** Reads the receipt with AI and fills in the details that could be extracted. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await requireUser();
  return json(await rescanReceipt(user, id));
});
