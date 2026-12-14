"use client";

import { useRef, useState, type ReactNode } from "react";
import { Check, Paperclip, Plus, X } from "lucide-react";
import { Button, Field, Input, Select, cn } from "@/components/ui/primitives";
import { errorMessage, request, useRefresh } from "@/lib/client/api";
import { RECEIPT_ACCEPT, formatBytes, validateReceiptFile } from "@/lib/client/receipts";
import { useToast } from "@/components/ui/overlay";

export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", className)}>{children}</div>;
}

/** Parses a money field; returns NaN for blank or invalid input. */
export function parseAmount(v: string): number {
  if (v.trim() === "") return NaN;
  return Math.round(Number(v) * 100) / 100;
}

const ADD = "__add__";

/** Category picker with built-in groups and an inline "add custom category" flow. */
export function CategorySelect({
  id,
  kind,
  value,
  onChange,
  options,
  groups,
}: {
  id?: string;
  kind: "expense" | "income" | "commitment" | "subscription";
  value: string;
  onChange: (next: string) => void;
  options: string[];
  groups?: { group: string; categories: string[] }[];
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useRefresh();
  const toast = useToast();

  async function add() {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (options.some((o) => o.toLowerCase() === trimmed.toLowerCase())) {
      onChange(options.find((o) => o.toLowerCase() === trimmed.toLowerCase())!);
      setAdding(false);
      setName("");
      return;
    }
    setBusy(true);
    try {
      await request("/api/data/categories", { body: { kind, name: trimmed } });
      await refresh();
      onChange(trimmed);
      setAdding(false);
      setName("");
    } catch (err) {
      toast.error("Could not add category", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (adding) {
    return (
      <div className="flex gap-2">
        <Input
          autoFocus
          value={name}
          maxLength={60}
          placeholder="New category name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setAdding(false);
            }
          }}
        />
        <Button variant="primary" loading={busy} onClick={add} aria-label="Save category" className="px-3">
          <Check className="size-4" />
        </Button>
        <Button variant="ghost" onClick={() => setAdding(false)} aria-label="Cancel" className="px-3">
          <X className="size-4" />
        </Button>
      </div>
    );
  }

  const known = options.includes(value);
  return (
    <Select
      id={id}
      value={value}
      onChange={(e) => {
        if (e.target.value === ADD) setAdding(true);
        else onChange(e.target.value);
      }}
    >
      {!value && <option value="">Select a category</option>}
      {value && !known && <option value={value}>{value}</option>}
      {groups
        ? groups.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </optgroup>
          ))
        : options.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
      <option value={ADD}>＋ Add custom category…</option>
    </Select>
  );
}

/** File picker for attaching a receipt or supporting document to the record being saved. */
export function AttachmentField({
  label,
  file,
  onChange,
  hint,
}: {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
  hint?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Field label={label} optional hint={hint} error={error ?? undefined}>
      <input
        ref={input}
        type="file"
        accept={RECEIPT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (!f) return;
          const problem = validateReceiptFile(f);
          setError(problem);
          onChange(problem ? null : f);
        }}
      />
      {file ? (
        <div className="flex h-10 items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft px-3.5 text-sm">
          <Paperclip className="size-4 shrink-0 text-emerald-bright" />
          <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
          <span className="shrink-0 text-[12px] text-ink-2">{formatBytes(file.size)}</span>
          <button type="button" onClick={() => onChange(null)} aria-label="Remove file" className="text-ink-3 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex h-10 items-center gap-2 rounded-xl border border-dashed border-line-strong px-3.5 text-sm text-ink-2 transition-colors hover:border-emerald hover:text-ink"
        >
          <Plus className="size-4" />
          Attach JPG, PNG or PDF
        </button>
      )}
    </Field>
  );
}

/** Small summary tile used for live previews inside forms. */
export function PreviewStat({ label, value, tone }: { label: string; value: ReactNode; tone?: "emerald" | "gold" }) {
  return (
    <div className="rounded-xl border border-line bg-glass px-3.5 py-2.5">
      <p className="text-[11.5px] text-ink-3">{label}</p>
      <p className={cn("tnum mt-0.5 text-[15px] font-semibold", tone === "emerald" ? "text-emerald-bright" : tone === "gold" ? "text-gold" : "text-ink")}>{value}</p>
    </div>
  );
}
