"use client";

import { APP_NAME } from "@/lib/constants";

export type ExportFormat = "pdf" | "xlsx" | "csv";
export type ColumnType = "text" | "money" | "number" | "percent" | "date";
export type ExportColumn = { key: string; header: string; type?: ColumnType; width?: number };
export type ExportRow = Record<string, string | number | null | undefined>;
export type ExportSection = {
  title: string;
  description?: string;
  columns: ExportColumn[];
  rows: ExportRow[];
  /** Optional bold totals row */
  totals?: ExportRow;
};
export type ExportDoc = {
  /** File name without extension */
  filename: string;
  title: string;
  subtitle?: string;
  /** Key facts shown under the title, e.g. [["Period", "March 2026"]] */
  meta?: [string, string][];
  /** Footnotes and disclaimers */
  notes?: string[];
  sections: ExportSection[];
};

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function safeName(name: string): string {
  return name.replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").slice(0, 80) || "export";
}

function text(value: string | number | null | undefined, type: ColumnType | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") {
    if (type === "money") return value.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (type === "percent") return `${value.toFixed(1)}%`;
    return String(value);
  }
  return value;
}

// ── CSV ─────────────────────────────────────────────────────────────────────
function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "number" ? String(value) : value;
  // Neutralise spreadsheet formula injection from free-text fields.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(doc: ExportDoc): Blob {
  const lines: string[] = [csvCell(doc.title)];
  if (doc.subtitle) lines.push(csvCell(doc.subtitle));
  for (const [k, v] of doc.meta ?? []) lines.push(`${csvCell(k)},${csvCell(v)}`);
  for (const section of doc.sections) {
    lines.push("", csvCell(section.title));
    lines.push(section.columns.map((c) => csvCell(c.header)).join(","));
    for (const row of section.rows) lines.push(section.columns.map((c) => csvCell(row[c.key])).join(","));
    if (section.totals) lines.push(section.columns.map((c) => csvCell(section.totals![c.key])).join(","));
  }
  if (doc.notes?.length) {
    lines.push("");
    for (const n of doc.notes) lines.push(csvCell(n));
  }
  return new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
}

// ── Excel ───────────────────────────────────────────────────────────────────
async function toXlsx(doc: ExportDoc): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.created = new Date();
  const used = new Set<string>();
  const sheetName = (title: string) => {
    const base = title.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Sheet";
    let name = base;
    let i = 2;
    while (used.has(name.toLowerCase())) name = `${base} ${i++}`;
    used.add(name.toLowerCase());
    return name;
  };

  const summary = wb.addWorksheet(sheetName("Summary"));
  summary.columns = [{ width: 34 }, { width: 60 }];
  summary.addRow([doc.title]).font = { bold: true, size: 16 };
  if (doc.subtitle) summary.addRow([doc.subtitle]).font = { color: { argb: "FF5F6B67" } };
  summary.addRow([]);
  for (const [k, v] of doc.meta ?? []) {
    const row = summary.addRow([k, v]);
    row.getCell(1).font = { bold: true };
  }
  summary.addRow(["Generated", new Date().toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })]).getCell(1).font = { bold: true };
  if (doc.notes?.length) {
    summary.addRow([]);
    for (const n of doc.notes) {
      const row = summary.addRow([n]);
      summary.mergeCells(row.number, 1, row.number, 2);
      row.getCell(1).alignment = { wrapText: true, vertical: "top" };
      row.getCell(1).font = { italic: true, color: { argb: "FF5F6B67" } };
      row.height = Math.max(18, Math.ceil(n.length / 90) * 15);
    }
  }

  for (const section of doc.sections) {
    const ws = wb.addWorksheet(sheetName(section.title));
    ws.columns = section.columns.map((c) => ({
      key: c.key,
      width: c.width ?? (c.type === "money" || c.type === "number" || c.type === "percent" ? 16 : c.type === "date" ? 13 : 28),
    }));
    const header = ws.addRow(section.columns.map((c) => c.header));
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B6B4F" } };
      cell.alignment = { vertical: "middle" };
    });
    header.height = 20;
    ws.views = [{ state: "frozen", ySplit: 1 }];
    const add = (row: ExportRow, bold = false) => {
      const r = ws.addRow(section.columns.map((c) => row[c.key] ?? null));
      section.columns.forEach((c, i) => {
        const cell = r.getCell(i + 1);
        if (c.type === "money") cell.numFmt = '#,##0.00;[Red]-#,##0.00';
        if (c.type === "percent" && typeof cell.value === "number") {
          cell.value = (cell.value as number) / 100;
          cell.numFmt = "0.0%";
        }
        // Free text beginning with a formula character is stored as text, never evaluated.
        if (typeof cell.value === "string" && /^[=+\-@]/.test(cell.value)) cell.value = `'${cell.value}`;
      });
      if (bold) {
        r.font = { bold: true };
        r.eachCell((cell) => (cell.border = { top: { style: "thin", color: { argb: "FF9AA5A0" } } }));
      }
    };
    for (const row of section.rows) add(row);
    if (section.totals) add(section.totals, true);
    if (section.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: section.columns.length } };
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ── PDF ─────────────────────────────────────────────────────────────────────
const PDF_SUBSTITUTES: [RegExp, string][] = [
  [/\u2212/g, "-"], // minus sign
  [/[\u2192\u2794]/g, "->"],
  [/\u2248/g, "~"],
  [/\u2265/g, ">="],
  [/\u2264/g, "<="],
  [/[\u00a0\u2009\u202f]/g, " "],
];

/**
 * The PDF uses the built-in Helvetica font, which only covers Western European characters.
 * Symbols with a plain equivalent are swapped for it; anything else outside the font becomes "?"
 * instead of a random wrong glyph. (Excel and CSV exports keep every character.)
 */
export function pdfSafe(value: string): string {
  let out = value;
  for (const [pattern, plain] of PDF_SUBSTITUTES) out = out.replace(pattern, plain);
  return out.replace(/[^\t\n\r\x20-\x7e\u00a1-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/g, "?");
}

function pdfSafeDoc(doc: ExportDoc): ExportDoc {
  const cell = <T,>(v: T): T => (typeof v === "string" ? (pdfSafe(v) as T) : v);
  const row = <R extends Record<string, unknown>>(r: R): R => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cell(v)])) as R;
  return {
    ...doc,
    title: pdfSafe(doc.title),
    subtitle: doc.subtitle === undefined ? undefined : pdfSafe(doc.subtitle),
    meta: doc.meta?.map(([k, v]) => [pdfSafe(k), pdfSafe(v)]),
    notes: doc.notes?.map(pdfSafe),
    sections: doc.sections.map((s) => ({
      ...s,
      title: pdfSafe(s.title),
      description: s.description === undefined ? undefined : pdfSafe(s.description),
      columns: s.columns.map((c) => ({ ...c, header: pdfSafe(c.header) })),
      rows: s.rows.map(row),
      totals: s.totals ? row(s.totals) : undefined,
    })),
  };
}

async function toPdf(source: ExportDoc): Promise<Blob> {
  const doc = pdfSafeDoc(source);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const wide = doc.sections.some((s) => s.columns.length > 6);
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: wide ? "landscape" : "portrait" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 40;

  pdf.setFillColor(11, 107, 79);
  pdf.rect(0, 0, pageW, 6, "F");
  pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(11, 107, 79);
  pdf.text(APP_NAME, margin, 34);
  pdf.setFontSize(18).setTextColor(20, 26, 24);
  pdf.text(doc.title, margin, 58);
  let y = 58;
  if (doc.subtitle) {
    y += 16;
    pdf.setFont("helvetica", "normal").setFontSize(10).setTextColor(95, 107, 103);
    pdf.text(doc.subtitle, margin, y);
  }
  if (doc.meta?.length) {
    y += 10;
    pdf.setFontSize(9.5);
    // Size the label column to the longest label so values never collide with it.
    pdf.setFont("helvetica", "bold");
    const labelWidth = Math.min(260, Math.max(110, ...doc.meta.map(([k]) => pdf.getTextWidth(`${k}:`))) + 16);
    for (const [k, v] of doc.meta) {
      y += 14;
      pdf.setFont("helvetica", "bold").setTextColor(60, 70, 66).text(`${k}:`, margin, y);
      pdf.setFont("helvetica", "normal").setTextColor(20, 26, 24).text(v, margin + labelWidth, y);
    }
  }
  y += 22;

  for (const section of doc.sections) {
    if (y > pageH - 120) {
      pdf.addPage();
      y = margin;
    }
    pdf.setFont("helvetica", "bold").setFontSize(12).setTextColor(20, 26, 24);
    pdf.text(section.title, margin, y);
    y += 6;
    if (section.description) {
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(95, 107, 103);
      const lines = pdf.splitTextToSize(section.description, pageW - margin * 2) as string[];
      pdf.text(lines, margin, y + 10);
      y += lines.length * 11 + 4;
    }
    const numeric = (c: ExportColumn) => c.type === "money" || c.type === "number" || c.type === "percent";
    autoTable(pdf, {
      startY: y + 6,
      margin: { left: margin, right: margin },
      head: [section.columns.map((c) => c.header)],
      body: section.rows.length
        ? section.rows.map((row) => section.columns.map((c) => text(row[c.key], c.type)))
        : [[{ content: "No records", colSpan: section.columns.length, styles: { halign: "center", textColor: [140, 150, 146] } }]],
      foot: section.totals ? [section.columns.map((c) => text(section.totals![c.key], c.type))] : undefined,
      showFoot: "lastPage",
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 5, textColor: [30, 38, 35], lineColor: [226, 231, 229], lineWidth: 0.5, overflow: "linebreak" },
      headStyles: { fillColor: [11, 107, 79], textColor: 255, fontStyle: "bold" },
      footStyles: { fillColor: [240, 244, 242], textColor: [20, 26, 24], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [249, 251, 250] },
      columnStyles: Object.fromEntries(section.columns.map((c, i) => [i, { halign: numeric(c) ? "right" : "left" }])),
      didParseCell: (hook) => {
        if (hook.section !== "body") hook.cell.styles.halign = numeric(section.columns[hook.column.index]) ? "right" : "left";
      },
    });
    y = ((pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 30;
  }

  if (doc.notes?.length) {
    pdf.setFont("helvetica", "italic").setFontSize(8.5).setTextColor(95, 107, 103);
    for (const note of doc.notes) {
      const lines = pdf.splitTextToSize(note, pageW - margin * 2) as string[];
      if (y + lines.length * 11 > pageH - 50) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(lines, margin, y);
      y += lines.length * 11 + 6;
    }
  }

  const pages = pdf.getNumberOfPages();
  const stamp = new Date().toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short" });
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont("helvetica", "normal").setFontSize(8).setTextColor(140, 150, 146);
    pdf.text(`${APP_NAME} · Generated ${stamp}`, margin, pageH - 22);
    pdf.text(`Page ${i} of ${pages}`, pageW - margin, pageH - 22, { align: "right" });
  }
  return pdf.output("blob");
}

/** Builds the document in the chosen format and downloads it. Amounts are in RM. */
export async function exportDoc(doc: ExportDoc, format: ExportFormat): Promise<void> {
  const blob = format === "csv" ? toCsv(doc) : format === "xlsx" ? await toXlsx(doc) : await toPdf(doc);
  download(blob, `${safeName(doc.filename)}.${format}`);
}

/** Downloads any JSON-serialisable value as a file. */
export function downloadJson(value: unknown, filename: string) {
  download(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }), filename);
}
