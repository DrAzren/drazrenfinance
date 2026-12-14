"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  ImageIcon,
  LayoutGrid,
  Link2,
  Link2Off,
  List,
  Loader2,
  Plus,
  Receipt as ReceiptIcon,
  RefreshCw,
  ScanLine,
  Search,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import type { Receipt } from "@/db/schema";
import { errorMessage, request, useAppData, useRefresh, type AppData } from "@/lib/client/api";
import { useCategories } from "@/lib/client/categories";
import { RECEIPT_ACCEPT, formatBytes, receiptFileUrl, validateReceiptFile } from "@/lib/client/receipts";
import { MONTHS_LONG, diffDays, formatDate } from "@/lib/finance/dates";
import { formatRM, round2 } from "@/lib/finance/format";
import { expenseDefaultsFromReceipt } from "@/components/forms/form-host";
import { useForms } from "@/components/forms/forms-context";
import { FadeIn } from "@/components/ui/motion";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  MoneyInput,
  Notice,
  PageHeader,
  Segmented,
  Select,
  Switch,
  Textarea,
  cn,
} from "@/components/ui/primitives";

type DriveResult = { status: "uploaded" | "failed" | "not_connected"; message?: string };
type OcrResult = { status: "done" | "failed" | "unavailable" | "skipped"; message?: string };
type Data = AppData["data"];

const dateOf = (r: Receipt) => r.receiptDate ?? r.createdAt.slice(0, 10);
const fileUrl = (r: Receipt) => `${receiptFileUrl(r.id)}?v=${encodeURIComponent(r.updatedAt)}`;
const isPdf = (r: Receipt) => r.mimeType === "application/pdf";

// ── Lookups ─────────────────────────────────────────────────────────────────
function linkedInfo(data: Data, r: Receipt): { kind: string; label: string; missing?: boolean } | null {
  if (!r.linkedType || !r.linkedId) return null;
  if (r.linkedType === "expense") {
    const e = data.expenses.find((x) => x.id === r.linkedId);
    return e ? { kind: "Expense", label: `${e.name} · ${formatRM(e.amount)} · ${formatDate(e.date)}` } : { kind: "Expense", label: "The linked expense no longer exists", missing: true };
  }
  if (r.linkedType === "income") {
    const i = data.incomes.find((x) => x.id === r.linkedId);
    return i ? { kind: "Income", label: `${i.description} · ${formatRM(i.amount)} · ${formatDate(i.date)}` } : { kind: "Income", label: "The linked income no longer exists", missing: true };
  }
  if (r.linkedType === "tax") {
    const t = data.taxRecords.find((x) => x.id === r.linkedId);
    return t ? { kind: "Tax record", label: `${t.description} · ${formatRM(t.amount)} · YA ${t.year}` } : { kind: "Tax record", label: "The linked tax record no longer exists", missing: true };
  }
  const c = data.commitments.find((x) => x.id === r.linkedId);
  return c ? { kind: "Commitment", label: `${c.name} · ${formatRM(c.amount)}` } : { kind: "Commitment", label: "The linked commitment no longer exists", missing: true };
}

function reliefName(data: Data, r: Receipt): string | null {
  if (!r.suggestedTaxCode) return null;
  const match = data.taxCategories.find((c) => c.code === r.suggestedTaxCode && c.year === r.year) ?? data.taxCategories.find((c) => c.code === r.suggestedTaxCode);
  return match?.name ?? r.suggestedTaxCode;
}

// ── Badges ──────────────────────────────────────────────────────────────────
function DriveBadge({ r }: { r: Receipt }) {
  if (r.driveStatus === "uploaded")
    return (
      <Badge tone="emerald" icon={<CloudUpload className="size-3" />}>
        In Google Drive
      </Badge>
    );
  if (r.driveStatus === "failed")
    return (
      <Badge tone="critical" icon={<AlertTriangle className="size-3" />}>
        Drive upload failed
      </Badge>
    );
  return (
    <Badge tone="warning" icon={<CloudOff className="size-3" />}>
      Not in Drive
    </Badge>
  );
}

function OcrBadge({ r }: { r: Receipt }) {
  if (r.ocrStatus === "done")
    return (
      <Badge tone="gold" icon={<ScanLine className="size-3" />}>
        Read by AI
      </Badge>
    );
  if (r.ocrStatus === "failed")
    return (
      <Badge tone="warning" icon={<ScanLine className="size-3" />}>
        AI could not read
      </Badge>
    );
  return null;
}

// ── Previews ────────────────────────────────────────────────────────────────
function Thumb({ r, className }: { r: Receipt; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (isPdf(r) || broken) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-1.5 bg-glass-strong text-ink-3", className)}>
        {isPdf(r) ? <FileText className="size-7" /> : <ImageIcon className="size-7" />}
        <span className="text-[10.5px] font-semibold uppercase tracking-wider">{isPdf(r) ? "PDF" : "Image"}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={fileUrl(r)} alt="" loading="lazy" onError={() => setBroken(true)} className={cn("bg-glass-strong object-cover", className)} />
  );
}

/** PDFs are fetched and shown from a blob URL so the browser's viewer can embed them. */
function PdfPreview({ r }: { r: Receipt }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const src = fileUrl(r);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    fetch(src, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error("failed"))))
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) {
    return (
      <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-3 p-6 text-center text-[13px] text-ink-2">
        <FileText className="size-8 text-ink-3" />
        The PDF could not be loaded for preview.
        <a href={receiptFileUrl(r.id, true)} className="font-medium text-emerald-bright hover:underline">
          Download it instead
        </a>
      </div>
    );
  }
  if (!url) {
    return (
      <div className="flex h-full min-h-[280px] items-center justify-center gap-2 text-[13px] text-ink-3">
        <Loader2 className="size-4 animate-spin" /> Loading PDF…
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <iframe src={url} title={r.originalName} className="h-[52vh] min-h-[320px] w-full flex-1 rounded-xl bg-white" />
      <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 self-start text-[12.5px] font-medium text-emerald-bright hover:underline">
        <ExternalLink className="size-3.5" /> Open PDF in a new tab
      </a>
    </div>
  );
}

// ── Detail modal ────────────────────────────────────────────────────────────
function ReceiptDetail({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const app = useAppData().data!;
  const data = app.data;
  const refresh = useRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const { openForm } = useForms();
  const categories = useCategories();
  const fileInput = useRef<HTMLInputElement>(null);

  const [merchant, setMerchant] = useState(receipt.merchant);
  const [date, setDate] = useState(receipt.receiptDate ?? "");
  const [amount, setAmount] = useState(receipt.amount === null ? "" : String(receipt.amount));
  const [category, setCategory] = useState(receipt.category);
  const [taxCode, setTaxCode] = useState(receipt.suggestedTaxCode ?? "");
  const [isTaxDocument, setIsTaxDocument] = useState(receipt.isTaxDocument);
  const [notes, setNotes] = useState(receipt.notes);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "good" | "warning" | "critical" | "info"; text: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickQuery, setPickQuery] = useState("");

  // Keep the form in step when the server fills details in (AI read, file replacement).
  useEffect(() => {
    setMerchant(receipt.merchant);
    setDate(receipt.receiptDate ?? "");
    setAmount(receipt.amount === null ? "" : String(receipt.amount));
    setCategory(receipt.category);
    setTaxCode(receipt.suggestedTaxCode ?? "");
    setIsTaxDocument(receipt.isTaxDocument);
    setNotes(receipt.notes);
  }, [receipt.id, receipt.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const drive = app.integrations.drive;
  const ai = app.integrations.ai;
  const link = linkedInfo(data, receipt);
  const linkedExpense = receipt.linkedType === "expense" ? data.expenses.find((e) => e.id === receipt.linkedId) : undefined;
  const reliefs = data.taxCategories.filter((c) => c.year === receipt.year && c.active && !c.automatic);
  const taxCodeKnown = !taxCode || reliefs.some((c) => c.code === taxCode);
  const categoryKnown = !category || categories.expense.includes(category);

  const dirty =
    merchant !== receipt.merchant ||
    date !== (receipt.receiptDate ?? "") ||
    amount !== (receipt.amount === null ? "" : String(receipt.amount)) ||
    category !== receipt.category ||
    taxCode !== (receipt.suggestedTaxCode ?? "") ||
    isTaxDocument !== receipt.isTaxDocument ||
    notes !== receipt.notes;

  const candidates = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    const anchor = dateOf(receipt);
    return data.expenses
      .filter((e) => !q || `${e.name} ${e.merchant} ${e.category} ${e.amount.toFixed(2)}`.toLowerCase().includes(q))
      .map((e) => ({ e, exact: receipt.amount !== null && Math.abs(e.amount - receipt.amount) < 0.005, distance: Math.abs(diffDays(anchor, e.date)) }))
      .sort((a, b) => Number(b.exact) - Number(a.exact) || a.distance - b.distance)
      .slice(0, 8);
  }, [data.expenses, pickQuery, receipt]);

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setMessage({ tone: "critical", text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run("save", async () => {
      const value = amount.trim() === "" ? null : Number(amount);
      if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error("Enter a valid amount.");
      const res = await request<{ receipt: Receipt; driveWarning?: string }>(`/api/receipts/${receipt.id}`, {
        method: "PATCH",
        body: {
          merchant: merchant.trim(),
          receiptDate: date || null,
          amount: value === null ? null : round2(value),
          category,
          suggestedTaxCode: taxCode || null,
          isTaxDocument,
          notes: notes.trim(),
        },
      });
      await refresh();
      if (res.driveWarning) setMessage({ tone: "warning", text: res.driveWarning });
      else toast.success("Receipt details saved");
    });

  const sendToDrive = () =>
    run("drive", async () => {
      const res = await request<{ receipt: Receipt; drive: DriveResult }>(`/api/receipts/${receipt.id}/drive`, { method: "POST" });
      await refresh();
      if (res.drive.status === "uploaded") setMessage({ tone: "good", text: `Google Drive confirmed the upload${res.receipt.driveFolderPath ? ` to ${res.receipt.driveFolderPath}` : ""}.` });
      else if (res.drive.status === "failed") setMessage({ tone: "critical", text: `The upload to Google Drive failed: ${res.drive.message ?? "unknown error"}` });
      else setMessage({ tone: "warning", text: "Google Drive is not connected, so the receipt was not uploaded." });
    });

  const scan = () =>
    run("scan", async () => {
      const res = await request<{ receipt: Receipt; ocr: OcrResult }>(`/api/receipts/${receipt.id}/scan`, { method: "POST" });
      await refresh();
      if (res.ocr.status === "done") setMessage({ tone: "good", text: "Details were read from the receipt. Please check them — AI reading can be wrong." });
      else setMessage({ tone: "warning", text: res.ocr.message ?? "The receipt could not be read." });
    });

  const replace = (file: File) =>
    run("replace", async () => {
      const problem = validateReceiptFile(file);
      if (problem) throw new Error(problem);
      const form = new FormData();
      form.set("file", file);
      const res = await request<{ receipt: Receipt; drive: DriveResult }>(`/api/receipts/${receipt.id}`, { method: "PUT", raw: form });
      await refresh();
      if (res.drive.status === "uploaded") setMessage({ tone: "good", text: "File replaced. Google Drive confirmed the new copy; the old one was moved to the Drive bin." });
      else if (res.drive.status === "failed") setMessage({ tone: "warning", text: `File replaced in the app, but the Google Drive upload failed: ${res.drive.message ?? "unknown error"}` });
      else setMessage({ tone: "info", text: "File replaced. It is stored in the app only because Google Drive is not connected." });
    });

  const setLink = (body: { linkedType: "expense" | null; linkedId: string | null }, done: string) =>
    run("link", async () => {
      await request(`/api/receipts/${receipt.id}`, { method: "PATCH", body });
      await refresh();
      setPicking(false);
      setPickQuery("");
      toast.success(done);
    });

  async function remove() {
    const ok = await confirm({
      title: "Delete this receipt?",
      body: receipt.driveFileId
        ? "The stored file is deleted from the app and its Google Drive copy is moved to the Drive bin. Linked transactions are kept."
        : "The stored file is deleted from the app. Linked transactions are kept.",
      confirmLabel: "Delete receipt",
      danger: true,
    });
    if (!ok) return;
    await run("delete", async () => {
      const res = await request<{ ok: boolean; driveRemoved: boolean | null }>(`/api/receipts/${receipt.id}`, { method: "DELETE" });
      onClose();
      await refresh();
      if (res.driveRemoved === true) toast.success("Receipt deleted", "The Google Drive copy was moved to the Drive bin.");
      else if (res.driveRemoved === false) toast.warning("Receipt deleted from the app", "The Google Drive copy could not be removed — delete it in Drive if needed.");
      else toast.success("Receipt deleted");
    });
  }

  function createExpense() {
    onClose();
    openForm({
      kind: "expense",
      receiptId: receipt.id,
      defaults: expenseDefaultsFromReceipt(receipt, app.today, (year, code) => data.taxCategories.some((c) => c.year === year && c.code === code && c.active)),
    });
  }

  const working = busy !== null;

  return (
    <Modal
      open
      onClose={() => !working && onClose()}
      size="xl"
      title={receipt.merchant || receipt.originalName}
      description={`${receipt.originalName} · ${formatBytes(receipt.size)} · added ${formatDate(receipt.createdAt.slice(0, 10))}`}
      footer={
        <>
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove} loading={busy === "delete"} disabled={working} className="mr-auto">
            Delete
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={working}>
            Close
          </Button>
          <Button variant="primary" onClick={save} loading={busy === "save"} disabled={working || !dirty}>
            Save details
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Preview and file actions */}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="overflow-hidden rounded-2xl border border-line bg-glass p-2">
            {isPdf(receipt) ? (
              <PdfPreview r={receipt} />
            ) : (
              <a href={fileUrl(receipt)} target="_blank" rel="noopener noreferrer" title="Open full size">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(receipt)} alt={`Receipt from ${receipt.merchant || "unknown merchant"}`} className="mx-auto max-h-[56vh] w-auto rounded-xl object-contain" />
              </a>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <a href={receiptFileUrl(receipt.id, true)}>
              <Button size="sm" icon={<Download className="size-4" />}>
                Download
              </Button>
            </a>
            {receipt.driveWebViewLink && (
              <a href={receipt.driveWebViewLink} target="_blank" rel="noopener noreferrer">
                <Button size="sm" icon={<ExternalLink className="size-4" />}>
                  Open in Google Drive
                </Button>
              </a>
            )}
            <Button size="sm" icon={<RefreshCw className="size-4" />} onClick={() => fileInput.current?.click()} loading={busy === "replace"} disabled={working}>
              Replace file
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept={RECEIPT_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void replace(file);
              }}
            />
          </div>

          {/* Google Drive */}
          <div className="rounded-2xl border border-line bg-glass p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-ink">Google Drive</p>
              <DriveBadge r={receipt} />
            </div>
            {receipt.driveStatus === "uploaded" ? (
              <p className="mt-2 flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-2">
                <FolderOpen className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                <span>
                  {receipt.driveFolderPath ?? "Uploaded"}
                  {receipt.driveUploadedAt && ` · confirmed ${formatDate(receipt.driveUploadedAt.slice(0, 10))}`}
                </span>
              </p>
            ) : (
              <>
                <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">
                  {receipt.driveStatus === "failed"
                    ? (receipt.driveError ?? "The last upload attempt failed.")
                    : drive.connected
                      ? "This receipt is stored in the app only. Send it to Drive to file it in your DR AZREN FINANCE folder."
                      : "This receipt is stored in the app only. Connect Google Drive to file a copy there."}
                </p>
                <div className="mt-3">
                  {drive.connected ? (
                    <Button size="sm" variant="secondary" icon={<CloudUpload className="size-4" />} onClick={sendToDrive} loading={busy === "drive"} disabled={working}>
                      {receipt.driveStatus === "failed" ? "Retry upload" : "Send to Drive"}
                    </Button>
                  ) : (
                    <Link href="/settings#drive" onClick={onClose}>
                      <Button size="sm">Set up Google Drive</Button>
                    </Link>
                  )}
                </div>
              </>
            )}
          </div>

          {/* AI reading */}
          <div className="rounded-2xl border border-line bg-glass p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-ink">Read with AI</p>
              <OcrBadge r={receipt} />
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">
              {ai.configured
                ? "Extracts the merchant, date, total, a likely category and a possible tax relief. Always check the result against the receipt."
                : "Receipt reading needs an Anthropic API key. Add one in Settings, or fill in the details by hand."}
            </p>
            <div className="mt-3">
              {ai.configured ? (
                <Button size="sm" variant="gold" icon={<ScanLine className="size-4" />} onClick={scan} loading={busy === "scan"} disabled={working}>
                  {receipt.ocrStatus === "done" ? "Read again" : "Read receipt"}
                </Button>
              ) : (
                <Link href="/settings#ai" onClick={onClose}>
                  <Button size="sm">Set up AI</Button>
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Details and links */}
        <div className="flex min-w-0 flex-col gap-4">
          {message && (
            <Notice
              tone={message.tone}
              icon={message.tone === "good" ? <CheckCircle2 className="size-[18px]" /> : <AlertTriangle className="size-[18px]" />}
            >
              {message.text}
            </Notice>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Merchant" className="sm:col-span-2">
              <Input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Guardian Pharmacy" maxLength={200} />
            </Field>
            <Field label="Receipt date" hint="Decides the year and month the receipt is filed under.">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} max={app.today} />
            </Field>
            <Field label="Amount">
              <MoneyInput value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Category">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Not set</option>
                {!categoryKnown && <option value={category}>{category}</option>}
                {categories.expenseGroups.map((g) => (
                  <optgroup key={g.group} label={g.group}>
                    {g.categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label={`Possible tax relief (YA ${receipt.year})`} hint="A suggestion only — eligibility depends on LHDN rules.">
              <Select value={taxCode} onChange={(e) => setTaxCode(e.target.value)}>
                <option value="">None</option>
                {!taxCodeKnown && <option value={taxCode}>{reliefName(data, receipt) ?? taxCode}</option>}
                {reliefs.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notes" optional className="sm:col-span-2">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
            </Field>
          </div>

          <div className="rounded-2xl border border-line bg-glass p-4">
            <Switch
              checked={isTaxDocument}
              onChange={setIsTaxDocument}
              label="Tax document"
              description="File under TAX DOCUMENTS instead of the year and month folder (EA form, annual statements, relief receipts)."
            />
          </div>

          {/* Linked transaction */}
          <div className="rounded-2xl border border-line bg-glass p-4">
            <p className="text-[13px] font-semibold text-ink">Linked transaction</p>
            {link ? (
              <>
                <p className={cn("mt-2 flex items-start gap-2 text-[13px] leading-relaxed", link.missing ? "text-warning" : "text-ink-2")}>
                  <Link2 className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    <span className="font-medium text-ink">{link.kind}</span> · {link.label}
                  </span>
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {linkedExpense && (
                    <Button
                      size="sm"
                      onClick={() => {
                        onClose();
                        openForm({ kind: "expense", record: linkedExpense });
                      }}
                      disabled={working}
                    >
                      Open expense
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={<Link2Off className="size-4" />} onClick={() => setLink({ linkedType: null, linkedId: null }, "Receipt unlinked")} loading={busy === "link"} disabled={working}>
                    Unlink
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">Not linked to any transaction yet.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={createExpense} disabled={working}>
                    Create expense from receipt
                  </Button>
                  <Button size="sm" icon={<Link2 className="size-4" />} onClick={() => setPicking((p) => !p)} disabled={working}>
                    {picking ? "Cancel" : "Link to an expense"}
                  </Button>
                </div>
                {picking && (
                  <div className="mt-3">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
                      <Input value={pickQuery} onChange={(e) => setPickQuery(e.target.value)} placeholder="Search expenses by name, merchant or amount" className="pl-9" />
                    </div>
                    <ul className="mt-2 flex max-h-64 flex-col gap-1 overflow-y-auto scroll-thin">
                      {candidates.map(({ e, exact }) => (
                        <li key={e.id}>
                          <button
                            type="button"
                            onClick={() => setLink({ linkedType: "expense", linkedId: e.id }, "Receipt linked to expense")}
                            disabled={working}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-glass-strong disabled:opacity-50"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] text-ink">{e.name}</span>
                              <span className="block truncate text-[12px] text-ink-3">
                                {formatDate(e.date)} · {e.category}
                                {e.merchant && ` · ${e.merchant}`}
                              </span>
                            </span>
                            {exact && <Badge tone="good">Same amount</Badge>}
                            <span className="tnum shrink-0 text-[13px] font-medium text-ink">{formatRM(e.amount)}</span>
                          </button>
                        </li>
                      ))}
                      {!candidates.length && <li className="px-3 py-4 text-center text-[12.5px] text-ink-3">No matching expenses</li>}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
type Filters = { year: string; month: string; category: string; merchant: string; drive: string; link: string; tax: string };
const NO_FILTERS: Filters = { year: "", month: "", category: "", merchant: "", drive: "", link: "", tax: "" };

function StatTile({ label, value, hint, tone, delay }: { label: string; value: number; hint?: string; tone?: "warning" | "emerald"; delay: number }) {
  return (
    <FadeIn delay={delay}>
      <Card className="h-full !p-4">
        <p className="text-[12px] font-medium text-ink-2">{label}</p>
        <p className={cn("mt-1.5 text-[24px] font-semibold leading-none tracking-tight", tone === "warning" && value > 0 ? "text-warning" : tone === "emerald" ? "text-emerald-bright" : "text-ink")}>
          {value.toLocaleString("en-MY")}
        </p>
        {hint && <p className="mt-2 text-[11.5px] leading-snug text-ink-3">{hint}</p>}
      </Card>
    </FadeIn>
  );
}

export default function ReceiptVaultPage() {
  const app = useAppData().data!;
  const data = app.data;
  const receipts = data.receipts;
  const drive = app.integrations.drive;
  const refresh = useRefresh();
  const toast = useToast();
  const { openForm } = useForms();

  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const selected = selectedId ? (receipts.find((r) => r.id === selectedId) ?? null) : null;
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  const stats = useMemo(
    () => ({
      total: receipts.length,
      inDrive: receipts.filter((r) => r.driveStatus === "uploaded").length,
      notInDrive: receipts.filter((r) => r.driveStatus !== "uploaded").length,
      failed: receipts.filter((r) => r.driveStatus === "failed").length,
      unlinked: receipts.filter((r) => !r.linkedId).length,
      tax: receipts.filter((r) => r.isTaxDocument).length,
    }),
    [receipts],
  );

  const options = useMemo(() => {
    const uniq = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return {
      years: [...new Set(receipts.map((r) => r.year))].sort((a, b) => b - a),
      categories: uniq(receipts.map((r) => r.category)),
      merchants: uniq(receipts.map((r) => r.merchant)),
    };
  }, [receipts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return receipts
      .filter((r) => {
        if (q && !`${r.merchant} ${r.originalName} ${r.notes} ${r.category}`.toLowerCase().includes(q)) return false;
        if (filters.year && String(r.year) !== filters.year) return false;
        if (filters.month && String(r.month) !== filters.month) return false;
        if (filters.category && r.category !== filters.category) return false;
        if (filters.merchant && r.merchant !== filters.merchant) return false;
        if (filters.drive === "uploaded" && r.driveStatus !== "uploaded") return false;
        if (filters.drive === "failed" && r.driveStatus !== "failed") return false;
        if (filters.drive === "not" && (r.driveStatus === "uploaded" || r.driveStatus === "failed")) return false;
        if (filters.link === "linked" && !r.linkedId) return false;
        if (filters.link === "unlinked" && r.linkedId) return false;
        if (filters.tax === "tax" && !r.isTaxDocument) return false;
        if (filters.tax === "other" && r.isTaxDocument) return false;
        return true;
      })
      .sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || b.createdAt.localeCompare(a.createdAt));
  }, [receipts, query, filters]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; items: Receipt[]; total: number }>();
    for (const r of filtered) {
      const key = `${r.year}-${String(r.month).padStart(2, "0")}`;
      const g = map.get(key) ?? { key, label: `${MONTHS_LONG[r.month - 1]} ${r.year}`, items: [], total: 0 };
      g.items.push(r);
      g.total = round2(g.total + (r.amount ?? 0));
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
  }, [filtered]);

  const activeFilters = Object.values(filters).filter(Boolean).length + (query.trim() ? 1 : 0);

  async function syncDrive() {
    setSyncing(true);
    try {
      const res = await request<{ attempted: number; uploaded: number; failed: { id: string; name: string; message: string }[] }>("/api/drive/sync", { method: "POST" });
      await refresh();
      if (res.attempted === 0) toast.info("Nothing to send", "Every receipt is already in Google Drive.");
      else if (!res.failed.length) toast.success(`${res.uploaded} receipt${res.uploaded === 1 ? "" : "s"} uploaded`, "Google Drive confirmed every file.");
      else
        toast.warning(
          `${res.uploaded} uploaded, ${res.failed.length} failed`,
          `${res.failed[0].name}: ${res.failed[0].message}${res.failed.length > 1 ? ` (and ${res.failed.length - 1} more)` : ""}`,
        );
    } catch (err) {
      toast.error("Could not send receipts to Google Drive", errorMessage(err));
    } finally {
      setSyncing(false);
    }
  }

  const upload = (
    <Button variant="primary" icon={<UploadCloud className="size-4" />} onClick={() => openForm({ kind: "receipt" })}>
      Upload receipts
    </Button>
  );

  return (
    <div>
      <PageHeader
        title="Receipt Vault"
        description="Every receipt and tax document in one place — searchable, linked to your transactions and filed by year and month."
        actions={upload}
      />

      {/* Google Drive status */}
      {drive.connected ? (
        <FadeIn>
          <Card className="mb-5 flex flex-col gap-3 !p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-soft text-emerald-bright">
                <CloudUpload className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                  Google Drive connected
                  <Badge tone="good" icon={<CheckCircle2 className="size-3" />}>
                    Active
                  </Badge>
                </p>
                <p className="mt-0.5 truncate text-[12.5px] text-ink-2">
                  {drive.account?.email ? `${drive.account.email} · ` : ""}New receipts are filed under DR AZREN FINANCE / year / month.
                </p>
              </div>
            </div>
            {stats.notInDrive > 0 ? (
              <Button icon={<CloudUpload className="size-4" />} onClick={syncDrive} loading={syncing}>
                {syncing ? "Sending…" : `Send ${stats.notInDrive} pending to Drive`}
              </Button>
            ) : (
              stats.total > 0 && <span className="text-[12.5px] text-ink-3">All receipts are in Drive</span>
            )}
          </Card>
        </FadeIn>
      ) : (
        <Notice
          className="mb-5"
          tone="warning"
          icon={<CloudOff className="size-[18px]" />}
          title="Google Drive is not connected"
          action={
            <Link href="/settings#drive">
              <Button size="sm" variant="secondary">
                Set up Google Drive
              </Button>
            </Link>
          }
        >
          Receipts are stored securely inside this app only and are marked “Not in Drive”. Connect Google Drive in Settings to file a copy of each receipt in
          your own DR AZREN FINANCE folder; receipts already here can be sent across afterwards.
        </Notice>
      )}

      {receipts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ReceiptIcon className="size-6" />}
            title="Your vault is empty"
            description="Upload JPG, PNG or PDF receipts — one at a time or in bulk. Each can be linked to an expense and tagged for tax relief."
            action={upload}
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <StatTile label="Receipts" value={stats.total} hint="Stored in the app" delay={0} />
            <StatTile label="In Google Drive" value={stats.inDrive} hint="Confirmed by Drive" tone="emerald" delay={0.04} />
            <StatTile
              label="Not in Drive"
              value={stats.notInDrive}
              hint={stats.failed > 0 ? `${stats.failed} upload${stats.failed === 1 ? "" : "s"} failed` : "App copy only"}
              tone="warning"
              delay={0.08}
            />
            <StatTile label="Not linked" value={stats.unlinked} hint="No transaction attached" delay={0.12} />
            <StatTile label="Tax documents" value={stats.tax} hint="Filed under TAX DOCUMENTS" delay={0.16} />
          </div>

          {/* Search and filters */}
          <Card className="mb-5 !p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search merchant, file name, notes or category" className="pl-10" aria-label="Search receipts" />
              </div>
              <div className="flex items-center gap-2">
                {activeFilters > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<X className="size-3.5" />}
                    onClick={() => {
                      setFilters(NO_FILTERS);
                      setQuery("");
                    }}
                  >
                    Clear
                  </Button>
                )}
                <Segmented
                  size="sm"
                  label="Layout"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "grid", label: <LayoutGrid className="size-4" aria-label="Grid" /> },
                    { value: "list", label: <List className="size-4" aria-label="List" /> },
                  ]}
                />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
              <Select aria-label="Year" value={filters.year} onChange={set("year")}>
                <option value="">All years</option>
                {options.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
              <Select aria-label="Month" value={filters.month} onChange={set("month")}>
                <option value="">All months</option>
                {MONTHS_LONG.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </Select>
              <Select aria-label="Category" value={filters.category} onChange={set("category")}>
                <option value="">All categories</option>
                {options.categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <Select aria-label="Merchant" value={filters.merchant} onChange={set("merchant")}>
                <option value="">All merchants</option>
                {options.merchants.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
              <Select aria-label="Google Drive status" value={filters.drive} onChange={set("drive")}>
                <option value="">Any Drive status</option>
                <option value="uploaded">In Google Drive</option>
                <option value="not">Not in Drive</option>
                <option value="failed">Upload failed</option>
              </Select>
              <Select aria-label="Link status" value={filters.link} onChange={set("link")}>
                <option value="">Linked or not</option>
                <option value="linked">Linked</option>
                <option value="unlinked">Not linked</option>
              </Select>
              <Select aria-label="Document type" value={filters.tax} onChange={set("tax")}>
                <option value="">All documents</option>
                <option value="tax">Tax documents</option>
                <option value="other">Other receipts</option>
              </Select>
            </div>
          </Card>

          <p className="mb-3 text-[12.5px] text-ink-3">
            {filtered.length === receipts.length ? `${receipts.length} receipt${receipts.length === 1 ? "" : "s"}` : `${filtered.length} of ${receipts.length} receipts`}
          </p>

          {filtered.length === 0 ? (
            <Card>
              <EmptyState icon={<Search className="size-6" />} title="No receipts match" description="Try a different search or clear the filters." />
            </Card>
          ) : (
            <div className="flex flex-col gap-7">
              {groups.map((g) => (
                <section key={g.key}>
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <h2 className="text-[15px] font-semibold tracking-tight text-ink">{g.label}</h2>
                    <p className="text-[12.5px] text-ink-3">
                      {g.items.length} receipt{g.items.length === 1 ? "" : "s"}
                      {g.total > 0 && (
                        <>
                          {" · "}
                          <span className="tnum text-ink-2">{formatRM(g.total)}</span>
                        </>
                      )}
                    </p>
                  </div>

                  {view === "grid" ? (
                    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
                      {g.items.map((r, i) => (
                        <ReceiptCard key={r.id} r={r} data={data} index={i} onOpen={() => setSelectedId(r.id)} />
                      ))}
                    </div>
                  ) : (
                    <Card padded={false} className="overflow-hidden">
                      <ul className="divide-y divide-line">
                        {g.items.map((r) => (
                          <ReceiptRow key={r.id} r={r} data={data} onOpen={() => setSelectedId(r.id)} />
                        ))}
                      </ul>
                    </Card>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {selected && <ReceiptDetail key={selected.id} receipt={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function Meta({ r, data }: { r: Receipt; data: Data }): ReactNode {
  const link = linkedInfo(data, r);
  const relief = reliefName(data, r);
  return (
    <>
      {relief && (
        <p className="truncate text-[11.5px] text-ink-3" title="A suggestion only — verify eligibility against LHDN rules">
          Possible relief: <span className="text-gold">{relief}</span>
        </p>
      )}
      <p className={cn("flex items-center gap-1 truncate text-[11.5px]", link ? (link.missing ? "text-warning" : "text-ink-2") : "text-ink-3")}>
        {link ? <Link2 className="size-3 shrink-0" /> : <Link2Off className="size-3 shrink-0" />}
        <span className="truncate">{link ? `${link.kind}: ${link.label}` : "Not linked"}</span>
      </p>
    </>
  );
}

function ReceiptCard({ r, data, index, onOpen }: { r: Receipt; data: Data; index: number; onOpen: () => void }) {
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 8) * 0.03, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -3 }}
      className="glass group flex flex-col overflow-hidden rounded-[18px] text-left transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/40"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden">
        <Thumb r={r} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]" />
        {r.isTaxDocument && (
          <span className="absolute left-2 top-2">
            <Badge tone="gold">Tax document</Badge>
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="min-w-0 truncate text-[13.5px] font-semibold text-ink">{r.merchant || r.originalName}</p>
          {r.amount !== null && <p className="tnum shrink-0 text-[13.5px] font-semibold text-ink">{formatRM(r.amount)}</p>}
        </div>
        <p className="truncate text-[12px] text-ink-2">
          {formatDate(dateOf(r))}
          {!r.receiptDate && " (uploaded)"}
          {r.category && ` · ${r.category}`}
        </p>
        <Meta r={r} data={data} />
        <div className="mt-auto flex flex-wrap gap-1.5 pt-1.5">
          <DriveBadge r={r} />
          <OcrBadge r={r} />
        </div>
        {r.driveStatus === "uploaded" && r.driveFolderPath && <p className="truncate text-[11px] text-ink-3">{r.driveFolderPath}</p>}
        {r.driveStatus === "failed" && r.driveError && <p className="line-clamp-2 text-[11px] text-critical">{r.driveError}</p>}
      </div>
    </motion.button>
  );
}

function ReceiptRow({ r, data, onOpen }: { r: Receipt; data: Data; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-glass-strong sm:px-5">
        <Thumb r={r} className="size-12 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-ink">{r.merchant || r.originalName}</p>
          <p className="truncate text-[12px] text-ink-2">
            {formatDate(dateOf(r))}
            {r.category && ` · ${r.category}`}
            {r.isTaxDocument && " · Tax document"}
          </p>
          <Meta r={r} data={data} />
        </div>
        <div className="hidden shrink-0 flex-col items-end gap-1.5 sm:flex">
          <DriveBadge r={r} />
          <OcrBadge r={r} />
        </div>
        <p className="tnum w-24 shrink-0 text-right text-[13.5px] font-semibold text-ink">{r.amount !== null ? formatRM(r.amount) : "—"}</p>
      </button>
      {r.driveStatus === "failed" && r.driveError && <p className="px-4 pb-2.5 text-[11.5px] text-critical sm:px-5">{r.driveError}</p>}
    </li>
  );
}
