import { ApiError, json, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { assertLinkTarget, ingestReceipt, isLinkType, readUpload } from "@/lib/server/receipts";

export const maxDuration = 300;

/**
 * Uploads one receipt (multipart). The response states separately what happened to the local
 * copy, the AI reading and the Google Drive upload — Drive is only reported as "uploaded"
 * when Google confirmed the file.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "The upload could not be read. Please try again.");
  }
  const upload = await readUpload(form);
  const linkedType = form.get("linkedType");
  const linkedId = form.get("linkedId");
  let link: { type: "expense" | "income" | "tax" | "commitment"; id: string } | undefined;
  if (linkedType || linkedId) {
    if (!isLinkType(linkedType) || typeof linkedId !== "string" || !linkedId) throw new ApiError(400, "Invalid record to attach the receipt to.");
    await assertLinkTarget(user, linkedType, linkedId);
    link = { type: linkedType, id: linkedId };
  }
  const result = await ingestReceipt(user, upload, {
    scan: form.get("scan") === "1",
    link,
    isTaxDocument: form.get("isTaxDocument") === "1",
  });
  return json(result, result.duplicate ? 200 : 201);
});
