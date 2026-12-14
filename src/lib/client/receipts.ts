"use client";

import type { Receipt } from "@/db/schema";
import { RequestError } from "./api";

export const RECEIPT_ACCEPT = ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf";
export const RECEIPT_MAX_BYTES = 15 * 1024 * 1024;

export type ReceiptUploadResult = {
  receipt: Receipt;
  /** True when this exact file was already in the vault and the existing record was returned */
  duplicate: boolean;
  ocr: { status: "done" | "failed" | "unavailable" | "skipped"; message?: string };
  drive: { status: "uploaded" | "failed" | "not_connected"; message?: string };
};

export type ReceiptUploadOptions = {
  /** Read merchant, date, amount and category from the document with AI */
  scan?: boolean;
  linkedType?: "expense" | "income" | "tax" | "commitment";
  linkedId?: string;
  isTaxDocument?: boolean;
};

export function validateReceiptFile(file: File): string | null {
  const okType = /\.(jpe?g|png|pdf)$/i.test(file.name) || ["image/jpeg", "image/png", "application/pdf"].includes(file.type);
  if (!okType) return "Only JPG, JPEG, PNG and PDF files are supported.";
  if (file.size > RECEIPT_MAX_BYTES) return "File is larger than 15 MB.";
  if (file.size === 0) return "File is empty.";
  return null;
}

/** Uploads one receipt. Resolves only with what the server (and Google Drive, if connected) actually confirmed. */
export async function uploadReceipt(file: File, opts: ReceiptUploadOptions = {}): Promise<ReceiptUploadResult> {
  const form = new FormData();
  form.set("file", file);
  if (opts.scan) form.set("scan", "1");
  if (opts.linkedType && opts.linkedId) {
    form.set("linkedType", opts.linkedType);
    form.set("linkedId", opts.linkedId);
  }
  if (opts.isTaxDocument) form.set("isTaxDocument", "1");
  let res: Response;
  try {
    res = await fetch("/api/receipts", { method: "POST", body: form, credentials: "same-origin" });
  } catch {
    throw new RequestError("Could not reach the server. The receipt was not uploaded.", 0);
  }
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new RequestError(payload?.error ?? `Upload failed (${res.status})`, res.status);
  return payload as ReceiptUploadResult;
}

export function receiptFileUrl(id: string, download = false): string {
  return `/api/receipts/${id}/file${download ? "?download=1" : ""}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
