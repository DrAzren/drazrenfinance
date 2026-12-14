import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Receipt, User } from "@/db/schema";
import { EXPENSE_CATEGORIES } from "@/lib/constants";
import { isISODate, parts, todayISO } from "@/lib/finance/dates";
import { round2 } from "@/lib/finance/format";
import { aiErrorMessage, scanReceipt } from "./ai";
import { ApiError, nowIso } from "./api";
import { newId, sha256 } from "./crypto";
import { isDriveConnected, moveInDrive, trashInDrive, uploadToDrive } from "./drive";
import { dataDir } from "./env";
import { aiConfig } from "./integrations";

export const RECEIPT_MAX_BYTES = 15 * 1024 * 1024;

export type FileKind = { mime: "image/jpeg" | "image/png" | "application/pdf"; ext: "jpg" | "png" | "pdf" };

/** Identifies the file by its leading bytes. The browser-supplied name and type are never trusted. */
export function detectFileKind(buf: Buffer): FileKind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

/** Strips path components and control characters from a client-supplied file name. */
export function safeFileName(name: string, ext: string): string {
  const base = path
    .basename(name.replace(/\\/g, "/"))
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  const stem = base.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "receipt";
  return `${stem}.${ext}`;
}

function absolutePath(storagePath: string): string {
  const root = path.join(dataDir(), "receipts");
  const full = path.resolve(dataDir(), storagePath);
  if (!full.startsWith(root + path.sep)) throw new ApiError(500, "Invalid receipt storage path");
  return full;
}

async function storeFile(userId: string, id: string, ext: string, data: Buffer): Promise<string> {
  const rel = path.join("receipts", userId, `${id}.${ext}`);
  const full = absolutePath(rel);
  await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
  await fs.writeFile(full, data, { mode: 0o600 });
  return rel;
}

export async function readReceiptFile(receipt: Pick<Receipt, "storagePath">): Promise<Buffer> {
  try {
    return await fs.readFile(absolutePath(receipt.storagePath));
  } catch {
    throw new ApiError(404, "The stored file for this receipt is missing.");
  }
}

async function removeFile(storagePath: string) {
  await fs.rm(absolutePath(storagePath), { force: true }).catch(() => undefined);
}

export async function getReceipt(user: User, id: string): Promise<Receipt> {
  const db = await getDb();
  const row = await db.query.receipts.findFirst({ where: and(eq(schema.receipts.id, id), eq(schema.receipts.userId, user.id)) });
  if (!row) throw new ApiError(404, "Receipt not found");
  return row;
}

/** Reads the uploaded file out of a multipart request and validates size and type. */
export async function readUpload(form: FormData): Promise<{ data: Buffer; kind: FileKind; name: string }> {
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "No file was uploaded.");
  if (file.size === 0) throw new ApiError(400, "The file is empty.");
  if (file.size > RECEIPT_MAX_BYTES) throw new ApiError(413, "The file is larger than 15 MB.");
  const data = Buffer.from(await file.arrayBuffer());
  const kind = detectFileKind(data);
  if (!kind) throw new ApiError(415, "Only JPG, JPEG, PNG and PDF files are supported.");
  return { data, kind, name: safeFileName(file.name || "receipt", kind.ext) };
}

const LINK_TABLES = {
  expense: schema.expenses,
  income: schema.incomes,
  tax: schema.taxRecords,
  commitment: schema.commitments,
} as const;

export type LinkType = keyof typeof LINK_TABLES;

export function isLinkType(v: unknown): v is LinkType {
  return typeof v === "string" && v in LINK_TABLES;
}

/** Confirms the record a receipt is being attached to exists and belongs to the user. */
export async function assertLinkTarget(user: User, type: LinkType, id: string) {
  const db = await getDb();
  const table = LINK_TABLES[type];
  const rows = await db.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.userId, user.id))).limit(1);
  if (!rows.length) throw new ApiError(404, "The record to attach this receipt to was not found.");
}

export type OcrOutcome = { status: "done" | "failed" | "unavailable" | "skipped"; message?: string };
export type DriveOutcome = { status: "uploaded" | "failed" | "not_connected"; message?: string };

type OcrFields = Pick<Receipt, "merchant" | "receiptDate" | "amount" | "category" | "suggestedTaxCode" | "ocrStatus" | "ocrData">;

/** Runs AI extraction on a receipt. Never throws: the outcome says what happened. */
export async function extractReceipt(user: User, data: Buffer, mime: string, year: number): Promise<{ outcome: OcrOutcome; fields: Partial<OcrFields> }> {
  if (!(await aiConfig(user.id))) {
    return { outcome: { status: "unavailable", message: "Receipt scanning needs an Anthropic API key (Settings → AI)." }, fields: { ocrStatus: "unavailable" } };
  }
  try {
    const db = await getDb();
    const [customCategories, taxCategories] = await Promise.all([
      db.select().from(schema.categories).where(and(eq(schema.categories.userId, user.id), eq(schema.categories.kind, "expense"))),
      db.select().from(schema.taxCategories).where(and(eq(schema.taxCategories.userId, user.id), eq(schema.taxCategories.year, year))),
    ]);
    const { extraction, model } = await scanReceipt({
      userId: user.id,
      file: data,
      mimeType: mime,
      expenseCategories: [...EXPENSE_CATEGORIES, ...customCategories.map((c) => c.name)],
      taxCategories: taxCategories.filter((c) => c.active && !c.automatic).map((c) => ({ code: c.code, name: c.name, description: c.description })),
    });
    const fields: Partial<OcrFields> = { ocrStatus: "done", ocrData: JSON.stringify({ ...extraction, model }) };
    if (extraction.merchant) fields.merchant = extraction.merchant.slice(0, 200);
    if (extraction.date && isISODate(extraction.date)) fields.receiptDate = extraction.date;
    if (extraction.total !== null) fields.amount = round2(extraction.total);
    if (extraction.category) fields.category = extraction.category;
    fields.suggestedTaxCode = extraction.tax_relief_code;
    const nothing = !extraction.merchant && !extraction.date && extraction.total === null;
    return {
      outcome: nothing
        ? { status: "failed", message: extraction.is_receipt ? "The receipt could not be read clearly." : "This does not look like a receipt." }
        : { status: "done" },
      fields: nothing ? { ocrStatus: "failed", ocrData: fields.ocrData } : fields,
    };
  } catch (err) {
    console.error("[receipt-scan]", err);
    return { outcome: { status: "failed", message: aiErrorMessage(err) }, fields: { ocrStatus: "failed" } };
  }
}

type DriveFields = Pick<Receipt, "driveStatus" | "driveFileId" | "driveWebViewLink" | "driveFolderPath" | "driveError" | "driveUploadedAt">;

function driveFileName(r: Pick<Receipt, "originalName" | "receiptDate" | "createdAt">): string {
  return `${r.receiptDate ?? r.createdAt.slice(0, 10)} - ${r.originalName}`;
}

/**
 * Sends a receipt to Google Drive. Never throws. `uploaded` is returned only when Drive
 * confirmed the file; otherwise the record carries `failed` with the reason, or `not_connected`.
 */
export async function sendToDrive(
  user: User,
  receipt: Pick<Receipt, "originalName" | "mimeType" | "year" | "month" | "isTaxDocument" | "receiptDate" | "createdAt">,
  data: Buffer,
): Promise<{ outcome: DriveOutcome; fields: DriveFields }> {
  const empty = { driveFileId: null, driveWebViewLink: null, driveFolderPath: null, driveUploadedAt: null };
  if (!(await isDriveConnected(user.id))) {
    return { outcome: { status: "not_connected" }, fields: { ...empty, driveStatus: "not_connected", driveError: null } };
  }
  try {
    const up = await uploadToDrive(user.id, {
      name: driveFileName(receipt),
      mimeType: receipt.mimeType,
      data,
      year: receipt.year,
      month: receipt.month,
      isTaxDocument: receipt.isTaxDocument,
    });
    return {
      outcome: { status: "uploaded" },
      fields: { driveStatus: "uploaded", driveFileId: up.fileId, driveWebViewLink: up.webViewLink, driveFolderPath: up.folderPath, driveError: null, driveUploadedAt: nowIso() },
    };
  } catch (err) {
    const message = err instanceof ApiError ? err.message : "The upload to Google Drive failed.";
    if (!(err instanceof ApiError)) console.error("[drive-upload]", err);
    const lost = err instanceof ApiError && (err.code === "drive_reauth" || err.code === "drive_not_connected");
    return { outcome: { status: "failed", message }, fields: { ...empty, driveStatus: lost ? "not_connected" : "failed", driveError: message } };
  }
}

function periodOf(receiptDate: string | null, fallback: string): { year: number; month: number } {
  const { y, m } = parts(receiptDate ?? fallback);
  return { year: y, month: m };
}

export type IngestResult = { receipt: Receipt; duplicate: boolean; ocr: OcrOutcome; drive: DriveOutcome };

/** Stores a new receipt: local file, optional AI extraction, then Google Drive. */
export async function ingestReceipt(
  user: User,
  upload: { data: Buffer; kind: FileKind; name: string },
  opts: { scan: boolean; link?: { type: LinkType; id: string }; isTaxDocument: boolean },
): Promise<IngestResult> {
  const db = await getDb();
  const hash = sha256(upload.data);
  const existing = await db.query.receipts.findFirst({ where: and(eq(schema.receipts.userId, user.id), eq(schema.receipts.sha256, hash)) });
  if (existing) {
    let receipt = existing;
    if (opts.link && !existing.linkedId) {
      await db.update(schema.receipts).set({ linkedType: opts.link.type, linkedId: opts.link.id, updatedAt: nowIso() }).where(eq(schema.receipts.id, existing.id));
      receipt = { ...existing, linkedType: opts.link.type, linkedId: opts.link.id };
    }
    return {
      receipt,
      duplicate: true,
      ocr: { status: "skipped" },
      drive:
        receipt.driveStatus === "uploaded"
          ? { status: "uploaded" }
          : receipt.driveStatus === "failed"
            ? { status: "failed", message: receipt.driveError ?? undefined }
            : { status: "not_connected" },
    };
  }

  const id = newId();
  const now = nowIso();
  const today = todayISO();
  const storagePath = await storeFile(user.id, id, upload.kind.ext, upload.data);

  let ocr: OcrOutcome = { status: "skipped" };
  let ocrFields: Partial<OcrFields> = {};
  if (opts.scan) {
    const result = await extractReceipt(user, upload.data, upload.kind.mime, parts(today).y);
    ocr = result.outcome;
    ocrFields = result.fields;
  }

  const period = periodOf(ocrFields.receiptDate ?? null, today);
  const draft: Receipt = {
    id,
    userId: user.id,
    createdAt: now,
    updatedAt: now,
    isDemo: false,
    originalName: upload.name,
    mimeType: upload.kind.mime,
    size: upload.data.length,
    sha256: hash,
    storagePath,
    year: period.year,
    month: period.month,
    merchant: "",
    receiptDate: null,
    amount: null,
    category: "",
    suggestedTaxCode: null,
    isTaxDocument: opts.isTaxDocument,
    notes: "",
    ocrStatus: "none",
    ocrData: null,
    linkedType: opts.link?.type ?? null,
    linkedId: opts.link?.id ?? null,
    driveStatus: "not_connected",
    driveFileId: null,
    driveWebViewLink: null,
    driveFolderPath: null,
    driveError: null,
    driveUploadedAt: null,
    ...ocrFields,
  };
  const drive = await sendToDrive(user, draft, upload.data);
  const receipt: Receipt = { ...draft, ...drive.fields };
  try {
    await db.insert(schema.receipts).values(receipt);
  } catch (err) {
    await removeFile(storagePath);
    throw err;
  }
  return { receipt, duplicate: false, ocr, drive: drive.outcome };
}

/** Applies metadata edits; when the filing period changes, the Drive copy is moved to match. */
export async function updateReceipt(user: User, id: string, patch: Partial<Receipt>): Promise<{ receipt: Receipt; driveWarning?: string }> {
  const current = await getReceipt(user, id);
  const next: Receipt = { ...current, ...patch, updatedAt: nowIso() };
  if ("receiptDate" in patch) {
    const period = periodOf(next.receiptDate, current.createdAt.slice(0, 10));
    next.year = period.year;
    next.month = period.month;
  }
  let driveWarning: string | undefined;
  const moved = next.year !== current.year || next.month !== current.month || next.isTaxDocument !== current.isTaxDocument;
  if (moved && current.driveStatus === "uploaded" && current.driveFileId) {
    try {
      const res = await moveInDrive(user.id, current.driveFileId, next);
      next.driveFolderPath = res.folderPath;
    } catch (err) {
      driveWarning = `Saved, but the file could not be moved in Google Drive: ${err instanceof ApiError ? err.message : "unknown error"}`;
    }
  }
  const db = await getDb();
  await db.update(schema.receipts).set(next).where(and(eq(schema.receipts.id, id), eq(schema.receipts.userId, user.id)));
  return { receipt: next, driveWarning };
}

/** Replaces the stored document, keeping the record, its links and its details. */
export async function replaceReceiptFile(user: User, id: string, upload: { data: Buffer; kind: FileKind; name: string }): Promise<{ receipt: Receipt; drive: DriveOutcome }> {
  const current = await getReceipt(user, id);
  const db = await getDb();
  const hash = sha256(upload.data);
  const clash = await db.query.receipts.findFirst({ where: and(eq(schema.receipts.userId, user.id), eq(schema.receipts.sha256, hash)) });
  if (clash && clash.id !== id) throw new ApiError(409, "That exact file is already stored as another receipt.");
  const storagePath = await storeFile(user.id, `${id}-${Date.now()}`, upload.kind.ext, upload.data);
  const base: Receipt = {
    ...current,
    originalName: upload.name,
    mimeType: upload.kind.mime,
    size: upload.data.length,
    sha256: hash,
    storagePath,
    ocrStatus: "none",
    ocrData: null,
    updatedAt: nowIso(),
  };
  if (current.driveFileId) await trashInDrive(user.id, current.driveFileId).catch(() => undefined);
  const drive = await sendToDrive(user, base, upload.data);
  const receipt: Receipt = { ...base, ...drive.fields };
  await db.update(schema.receipts).set(receipt).where(and(eq(schema.receipts.id, id), eq(schema.receipts.userId, user.id)));
  await removeFile(current.storagePath);
  return { receipt, drive: drive.outcome };
}

export async function deleteReceipt(user: User, id: string): Promise<{ driveRemoved: boolean | null }> {
  const current = await getReceipt(user, id);
  let driveRemoved: boolean | null = null;
  if (current.driveFileId) {
    try {
      await trashInDrive(user.id, current.driveFileId);
      driveRemoved = true;
    } catch {
      driveRemoved = false;
    }
  }
  const db = await getDb();
  await db.delete(schema.receipts).where(and(eq(schema.receipts.id, id), eq(schema.receipts.userId, user.id)));
  await removeFile(current.storagePath);
  return { driveRemoved };
}

/** (Re)sends one receipt to Drive and records the confirmed result. */
export async function pushReceiptToDrive(user: User, id: string): Promise<{ receipt: Receipt; drive: DriveOutcome }> {
  const current = await getReceipt(user, id);
  if (current.driveStatus === "uploaded" && current.driveFileId) return { receipt: current, drive: { status: "uploaded" } };
  const data = await readReceiptFile(current);
  const drive = await sendToDrive(user, current, data);
  const receipt: Receipt = { ...current, ...drive.fields, updatedAt: nowIso() };
  const db = await getDb();
  await db.update(schema.receipts).set(receipt).where(and(eq(schema.receipts.id, id), eq(schema.receipts.userId, user.id)));
  return { receipt, drive: drive.outcome };
}

/** Re-runs AI extraction on a stored receipt and fills in what could be read. */
export async function rescanReceipt(user: User, id: string): Promise<{ receipt: Receipt; ocr: OcrOutcome }> {
  const current = await getReceipt(user, id);
  const data = await readReceiptFile(current);
  const { outcome, fields } = await extractReceipt(user, data, current.mimeType, current.year);
  const patch: Partial<Receipt> = { ...fields };
  // Never overwrite details the user already entered by hand with an empty read.
  if (outcome.status !== "done") {
    delete patch.merchant;
    delete patch.receiptDate;
    delete patch.amount;
    delete patch.category;
  }
  const { receipt } = await updateReceipt(user, id, patch);
  return { receipt, ocr: outcome };
}
