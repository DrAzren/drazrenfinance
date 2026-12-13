import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { getReceipt, readReceiptFile } from "@/lib/server/receipts";

/** Serves a stored receipt to its owner only. */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser();
  const receipt = await getReceipt(user, id);
  const data = await readReceiptFile(receipt);
  const download = new URL(req.url).searchParams.get("download") === "1";
  const ascii = receipt.originalName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": receipt.mimeType,
      "Content-Length": String(data.length),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(receipt.originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Images are fully sandboxed; PDFs are left to the browser's own (already isolated) viewer.
      "Content-Security-Policy": `default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'${receipt.mimeType === "application/pdf" ? "" : "; sandbox"}`,
    },
  });
});
