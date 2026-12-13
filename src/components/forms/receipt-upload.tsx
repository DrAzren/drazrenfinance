"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, CloudOff, CloudUpload, FileText, ImageIcon, Loader2, ScanLine, UploadCloud, X } from "lucide-react";
import { useAppData, useRefresh, errorMessage } from "@/lib/client/api";
import { RECEIPT_ACCEPT, formatBytes, uploadReceipt, validateReceiptFile, type ReceiptUploadResult } from "@/lib/client/receipts";
import { formatDate } from "@/lib/finance/dates";
import { formatRM } from "@/lib/finance/format";
import { Badge, Button, Notice, Switch, cn } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/overlay";
import type { FormRequest } from "./forms-context";

type Item = {
  key: string;
  file: File;
  state: "waiting" | "uploading" | "done" | "error";
  error?: string;
  result?: ReceiptUploadResult;
};

/** Bulk receipt uploader. Each file reports exactly what was stored, scanned and sent to Google Drive. */
export function ReceiptUpload({
  open,
  onClose,
  link,
  onCreateExpense,
}: {
  open: boolean;
  onClose: () => void;
  link?: Extract<FormRequest, { kind: "receipt" }>["link"];
  onCreateExpense: (result: ReceiptUploadResult) => void;
}) {
  const app = useAppData().data!;
  const refresh = useRefresh();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [scan, setScan] = useState(app.integrations.ai.configured);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const drive = app.integrations.drive;
  const ai = app.integrations.ai;

  function add(files: FileList | File[]) {
    const next: Item[] = [];
    for (const file of Array.from(files)) {
      const problem = validateReceiptFile(file);
      next.push({ key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`, file, state: problem ? "error" : "waiting", error: problem ?? undefined });
    }
    setItems((list) => [...list, ...next]);
  }

  async function start() {
    setRunning(true);
    // Sequential on purpose: keeps Drive folder creation and OCR calls orderly and progress readable.
    for (const item of items) {
      if (item.state !== "waiting") continue;
      setItems((list) => list.map((i) => (i.key === item.key ? { ...i, state: "uploading" } : i)));
      try {
        const result = await uploadReceipt(item.file, { scan: scan && ai.configured, linkedType: link?.type, linkedId: link?.id });
        setItems((list) => list.map((i) => (i.key === item.key ? { ...i, state: "done", result } : i)));
      } catch (err) {
        setItems((list) => list.map((i) => (i.key === item.key ? { ...i, state: "error", error: errorMessage(err) } : i)));
      }
    }
    await refresh();
    setRunning(false);
  }

  function close() {
    if (running) return;
    setItems([]);
    onClose();
  }

  const waiting = items.filter((i) => i.state === "waiting").length;
  const done = items.filter((i) => i.state === "done").length;

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title="Upload receipts"
      description={link ? `Files will be attached to ${link.label}.` : "Add one receipt or many at once — JPG, JPEG, PNG or PDF, up to 15 MB each."}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={running}>
            {done > 0 && waiting === 0 ? "Done" : "Cancel"}
          </Button>
          <Button variant="primary" onClick={start} loading={running} disabled={waiting === 0} icon={<CloudUpload className="size-4" />}>
            {running ? "Uploading…" : `Upload ${waiting || ""} file${waiting === 1 ? "" : "s"}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!drive.connected && (
          <Notice
            tone="warning"
            icon={<CloudOff className="size-[18px]" />}
            title="Google Drive is not connected"
            action={
              <Link href="/settings#drive" onClick={close}>
                <Button size="sm" variant="secondary">
                  Set up Google Drive
                </Button>
              </Link>
            }
          >
            Receipts uploaded now are stored securely inside this app only and are marked “Not in Drive”. Once Drive is connected you can send them
            there from the Receipt Vault.
          </Notice>
        )}

        <input
          ref={input}
          type="file"
          multiple
          accept={RECEIPT_ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length) add(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors",
            dragging ? "border-emerald bg-emerald-soft" : "border-line-strong hover:border-emerald/60 hover:bg-glass",
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-soft text-emerald-bright">
            <UploadCloud className="size-6" />
          </span>
          <span className="text-sm font-medium text-ink">Drop receipts here, or click to choose files</span>
          <span className="text-[12.5px] text-ink-3">You can select several files at once</span>
        </button>

        <div className="rounded-2xl border border-line bg-glass p-4">
          <Switch
            checked={scan && ai.configured}
            onChange={setScan}
            disabled={!ai.configured}
            label={
              <span className="inline-flex items-center gap-2">
                <ScanLine className="size-4 text-gold" /> Read receipt details with AI
              </span>
            }
            description={
              ai.configured
                ? "Extracts the merchant, date, total, a likely expense category and a possible tax relief category. Always check the result."
                : "Add an Anthropic API key in Settings to enable receipt scanning. Without it, you can still upload and fill in details by hand."
            }
          />
        </div>

        {items.length > 0 && (
          <ul className="flex flex-col gap-2">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <motion.li
                  key={item.key}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="rounded-2xl border border-line bg-glass p-3.5"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-glass-strong text-ink-2">
                      {item.file.type === "application/pdf" ? <FileText className="size-[18px]" /> : <ImageIcon className="size-[18px]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">{item.file.name}</p>
                        <span className="shrink-0 text-[12px] text-ink-3">{formatBytes(item.file.size)}</span>
                        {item.state === "waiting" && (
                          <button
                            type="button"
                            aria-label="Remove"
                            className="text-ink-3 hover:text-ink"
                            onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                          >
                            <X className="size-4" />
                          </button>
                        )}
                      </div>
                      {item.state === "uploading" && (
                        <p className="mt-1.5 flex items-center gap-2 text-[12.5px] text-ink-2">
                          <Loader2 className="size-3.5 animate-spin text-emerald-bright" />
                          Uploading{scan && ai.configured ? " and reading the receipt" : ""}…
                        </p>
                      )}
                      {item.state === "error" && (
                        <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-critical">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          {item.error}
                        </p>
                      )}
                      {item.state === "done" && item.result && <UploadOutcome result={item.result} onCreateExpense={onCreateExpense} linked={Boolean(link)} />}
                    </div>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </Modal>
  );
}

function UploadOutcome({
  result,
  onCreateExpense,
  linked,
}: {
  result: ReceiptUploadResult;
  onCreateExpense: (result: ReceiptUploadResult) => void;
  linked: boolean;
}) {
  const r = result.receipt;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="good" icon={<CheckCircle2 className="size-3" />}>
          {result.duplicate ? "Already in vault" : "Saved in app"}
        </Badge>
        {result.drive.status === "uploaded" && (
          <Badge tone="emerald" icon={<CloudUpload className="size-3" />}>
            In Google Drive · {r.driveFolderPath}
          </Badge>
        )}
        {result.drive.status === "failed" && (
          <Badge tone="critical" icon={<AlertTriangle className="size-3" />}>
            Drive upload failed
          </Badge>
        )}
        {result.drive.status === "not_connected" && (
          <Badge tone="warning" icon={<CloudOff className="size-3" />}>
            Not in Drive
          </Badge>
        )}
        {result.ocr.status === "done" && (
          <Badge tone="gold" icon={<ScanLine className="size-3" />}>
            Details read
          </Badge>
        )}
        {result.ocr.status === "failed" && <Badge tone="warning">Could not read details</Badge>}
      </div>
      {result.drive.status === "failed" && result.drive.message && <p className="text-[12px] text-critical">{result.drive.message}</p>}
      {result.ocr.status === "failed" && result.ocr.message && <p className="text-[12px] text-warning">{result.ocr.message}</p>}
      {(r.merchant || r.amount !== null || r.receiptDate) && (
        <p className="text-[12.5px] leading-relaxed text-ink-2">
          {r.merchant && <span className="font-medium text-ink">{r.merchant}</span>}
          {r.receiptDate && <> · {formatDate(r.receiptDate)}</>}
          {r.amount !== null && <> · {formatRM(r.amount)}</>}
          {r.category && <> · {r.category}</>}
        </p>
      )}
      {!linked && !r.linkedId && (
        <Button size="sm" variant="secondary" className="self-start" onClick={() => onCreateExpense(result)}>
          Create expense from this receipt
        </Button>
      )}
    </div>
  );
}
