import { TIMEZONE } from "@/lib/constants";

/** Calendar date as `YYYY-MM-DD`. Month as `YYYY-MM`. All maths is done in UTC to stay timezone-proof. */

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's date in Malaysia, regardless of where the server or browser is. */
export function todayISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function isISODate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const { y, m, d } = parts(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function parts(date: string): { y: number; m: number; d: number } {
  return { y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) };
}

export function toISO(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function toUTC(date: string): number {
  const { y, m, d } = parts(date);
  return Date.UTC(y, m - 1, d);
}

export function addDays(date: string, n: number): string {
  const t = new Date(toUTC(date) + n * 86400000);
  return toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: string, b: string): number {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

/** Adds months, clamping the day to the target month's length (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: string, n: number): string {
  const { y, m, d } = parts(date);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return toISO(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function ymOf(date: string): string {
  return date.slice(0, 7);
}

export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

export function monthStart(ym: string): string {
  return `${ym}-01`;
}

export function monthEnd(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return toISO(y, m, daysInMonth(y, m));
}

export function addMonthsYM(ym: string, n: number): string {
  return ymOf(addMonths(`${ym}-01`, n));
}

/** Number of months from `a` to `b` (YYYY-MM), positive when b is later. */
export function diffMonthsYM(a: string, b: string): number {
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
}

/** Inclusive list of months between two months. */
export function monthsBetween(fromYM: string, toYM: string): string[] {
  const out: string[] = [];
  const n = diffMonthsYM(fromYM, toYM);
  for (let i = 0; i <= n; i++) out.push(addMonthsYM(fromYM, i));
  return out;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Dec 2026" or "December 2026" */
export function monthLabel(ym: string, long = false): string {
  const m = Number(ym.slice(5, 7));
  return `${(long ? MONTHS_LONG : MONTHS_SHORT)[m - 1]} ${ym.slice(0, 4)}`;
}

export function monthShort(ym: string): string {
  return MONTHS_SHORT[Number(ym.slice(5, 7)) - 1];
}

/** "13 Dec 2026" */
export function formatDate(date: string | null | undefined, opts: { year?: boolean; weekday?: boolean } = {}): string {
  if (!date) return "—";
  const { y, m, d } = parts(date);
  let out = `${d} ${MONTHS_SHORT[m - 1]}`;
  if (opts.year !== false) out += ` ${y}`;
  if (opts.weekday) {
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(toUTC(date)).getUTCDay()];
    out = `${wd}, ${out}`;
  }
  return out;
}

/** "in 3 days", "today", "2 days ago" */
export function relativeDays(date: string, today: string = todayISO()): string {
  const n = diffDays(today, date);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  if (n > 0) return n < 60 ? `in ${n} days` : `in ${Math.round(n / 30)} months`;
  return -n < 60 ? `${-n} days ago` : `${Math.round(-n / 30)} months ago`;
}

export type RangePreset = "this_month" | "last_month" | "last_3_months" | "last_6_months" | "this_year" | "custom";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_3_months", label: "Last 3 months" },
  { value: "last_6_months", label: "Last 6 months" },
  { value: "this_year", label: "This year" },
  { value: "custom", label: "Custom range" },
];

export type DateRange = { from: string; to: string };

/** Resolves a preset to concrete dates. Multi-month presets include the current month. */
export function resolveRange(preset: RangePreset, today: string = todayISO(), custom?: DateRange): DateRange {
  const ym = ymOf(today);
  switch (preset) {
    case "this_month":
      return { from: monthStart(ym), to: monthEnd(ym) };
    case "last_month": {
      const p = addMonthsYM(ym, -1);
      return { from: monthStart(p), to: monthEnd(p) };
    }
    case "last_3_months":
      return { from: monthStart(addMonthsYM(ym, -2)), to: monthEnd(ym) };
    case "last_6_months":
      return { from: monthStart(addMonthsYM(ym, -5)), to: monthEnd(ym) };
    case "this_year":
      return { from: `${ym.slice(0, 4)}-01-01`, to: `${ym.slice(0, 4)}-12-31` };
    case "custom":
      if (custom && isISODate(custom.from) && isISODate(custom.to) && custom.from <= custom.to) return custom;
      return { from: monthStart(ym), to: monthEnd(ym) };
  }
}

/** The equally long period immediately before a range (for "vs previous period" comparisons). */
export function previousRange(range: DateRange): DateRange {
  const fromYM = ymOf(range.from);
  const toYM = ymOf(range.to);
  const wholeMonths = range.from === monthStart(fromYM) && range.to === monthEnd(toYM);
  if (wholeMonths) {
    const n = diffMonthsYM(fromYM, toYM) + 1;
    return { from: monthStart(addMonthsYM(fromYM, -n)), to: monthEnd(addMonthsYM(toYM, -n)) };
  }
  const len = diffDays(range.from, range.to) + 1;
  return { from: addDays(range.from, -len), to: addDays(range.from, -1) };
}
