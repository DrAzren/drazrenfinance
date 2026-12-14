import { z } from "zod";
import { ApiError, json, readJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { assertLinkTarget, deleteReceipt, readUpload, replaceReceiptFile, updateReceipt } from "@/lib/server/receipts";
import type { Receipt } from "@/db/schema";

export const maxDuration = 300;

type Params = { id: string };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");

const patch = z
  .object({
    merchant: z.string().trim().max(200),
    receiptDate: isoDate.nullable(),
    amount: z.number().min(0).max(100_000_000).nullable(),
    category: z.string().trim().max(80),
    suggestedTaxCode: z.string().trim().max(60).nullable(),
    isTaxDocument: z.boolean(),
    notes: z.string().trim().max(2000),
    linkedType: z.enum(["expense", "income", "tax", "commitment"]).nullable(),
    linkedId: z.string().max(60).nullable(),
  })
  .partial();

/** Edit receipt details or its link to a transaction. */
export const PATCH = route<Params>(async (req, { id }) => {
  const user = await requireUser();
  const raw = (await readJson(req)) as Record<string, unknown>;
  const parsed = patch.parse(raw);
  // Only touch the fields that were actually sent.
  const values: Partial<Receipt> = {};
  for (const key of Object.keys(parsed) as (keyof typeof parsed)[]) {
    if (key in raw) (values as Record<string, unknown>)[key] = parsed[key];
  }
  if ("linkedType" in values || "linkedId" in values) {
    if (values.linkedType && values.linkedId) await assertLinkTarget(user, values.linkedType as "expense", values.linkedId);
    else if (!values.linkedType && !values.linkedId) {
      values.linkedType = null;
      values.linkedId = null;
    } else throw new ApiError(400, "Provide both the record type and the record to link.");
  }
  return json(await updateReceipt(user, id, values));
});

/** Replace the stored document with a new file (multipart). */
export const PUT = route<Params>(async (req, { id }) => {
  const user = await requireUser();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "The upload could not be read. Please try again.");
  }
  return json(await replaceReceiptFile(user, id, await readUpload(form)));
});

export const DELETE = route<Params>(async (_req, { id }) => {
  const user = await requireUser();
  return json({ ok: true, ...(await deleteReceipt(user, id)) });
});
