import type { Commitment, Payment, Subscription } from "@/db/schema";
import { addMonths, diffDays, monthEnd, monthStart, parts, toISO, daysInMonth, ymOf } from "./dates";
import { round2 } from "./format";

/** Period length in months; 0 means a one-time payment. */
export function periodMonths(frequency: string, customMonths?: number | null): number {
  switch (frequency) {
    case "monthly":
      return 1;
    case "quarterly":
      return 3;
    case "semiannual":
      return 6;
    case "annual":
      return 12;
    case "custom":
      return customMonths && customMonths > 0 ? customMonths : 1;
    default:
      return 0;
  }
}

/** Amount to reserve each month so the payment is covered when it falls due. One-time payments return 0. */
export function monthlyEquivalent(amount: number, frequency: string, customMonths?: number | null): number {
  const p = periodMonths(frequency, customMonths);
  return p > 0 ? round2(amount / p) : 0;
}

/** Cost over a full year. One-time payments return 0. */
export function annualCost(amount: number, frequency: string, customMonths?: number | null): number {
  const p = periodMonths(frequency, customMonths);
  return p > 0 ? round2((amount * 12) / p) : 0;
}

export function frequencyLabel(frequency: string, customMonths?: number | null): string {
  switch (frequency) {
    case "monthly":
      return "Monthly";
    case "quarterly":
      return "Quarterly";
    case "semiannual":
      return "Every 6 months";
    case "annual":
      return "Annually";
    case "once":
      return "One-time";
    case "custom":
      return `Every ${customMonths ?? 1} month${(customMonths ?? 1) === 1 ? "" : "s"}`;
    default:
      return frequency;
  }
}

/** k-th occurrence relative to the anchor; the anchor's day-of-month is kept (clamped to month length). */
function occurrence(anchor: string, period: number, k: number): string {
  return addMonths(anchor, period * k);
}

/** All occurrences of a schedule that fall within [from, to], oldest first. */
export function occurrencesBetween(anchor: string, period: number, from: string, to: string): string[] {
  if (from > to) return [];
  if (period <= 0) return anchor >= from && anchor <= to ? [anchor] : [];
  const { y: ay, m: am } = parts(anchor);
  const { y: fy, m: fm } = parts(from);
  // First k whose month is >= the month of `from`, then step.
  let k = Math.floor(((fy - ay) * 12 + (fm - am)) / period) - 1;
  const out: string[] = [];
  for (let guard = 0; guard < 2000; guard++, k++) {
    const occ = occurrence(anchor, period, k);
    if (occ > to) break;
    if (occ >= from) out.push(occ);
  }
  return out;
}

// ── Commitments ─────────────────────────────────────────────────────────────

export function commitmentPeriod(c: Pick<Commitment, "frequency" | "customMonths">): number {
  return periodMonths(c.frequency, c.customMonths);
}

export function commitmentOccurrences(c: Commitment, from: string, to: string): string[] {
  const lo = c.startDate > from ? c.startDate : from;
  const hi = c.endDate && c.endDate < to ? c.endDate : to;
  // The anchor itself is always a valid occurrence even if entered before the start date.
  const occ = occurrencesBetween(c.dueDate, commitmentPeriod(c), from, hi);
  return occ.filter((d) => d >= lo || d === c.dueDate);
}

/** Whether the commitment is running during the given month. */
export function commitmentActiveInMonth(c: Commitment, ym: string): boolean {
  if (!c.active && !c.endDate) return false;
  if (c.startDate > monthEnd(ym)) return false;
  if (c.endDate && c.endDate < monthStart(ym)) return false;
  return true;
}

/**
 * What the commitment costs in a given month on a reserve basis:
 * recurring commitments count at their monthly equivalent, one-time payments count in full in their due month.
 */
export function commitmentMonthCost(c: Commitment, ym: string): number {
  if (c.frequency === "once") {
    if (!c.active && !c.endDate) return 0;
    return ymOf(c.dueDate) === ym ? c.amount : 0;
  }
  return commitmentActiveInMonth(c, ym) ? monthlyEquivalent(c.amount, c.frequency, c.customMonths) : 0;
}

export type DueStatus = "overdue" | "due_today" | "upcoming" | "paid" | "ended";

export type DueInfo = {
  /** Next occurrence still to be paid (may be in the past when overdue); null when nothing remains */
  due: string | null;
  status: DueStatus;
  /** Days until `due` (negative when overdue) */
  daysUntil: number | null;
  /** Most recent occurrence that has been paid */
  lastPaid: string | null;
};

function paidSet(payments: Payment[], kind: string, refId: string): Set<string> {
  const s = new Set<string>();
  for (const p of payments) if (p.kind === kind && p.refId === refId) s.add(p.dueDate);
  return s;
}

/** Commitments paid by auto debit are treated as settled once their due date has passed. */
export function isAutoPaid(c: Pick<Commitment, "paymentMethod">): boolean {
  return c.paymentMethod === "Auto Debit";
}

/**
 * Works out the payment status of a recurring schedule.
 * Only the most recent past occurrence can be "overdue", and only if it fell due after the record was created —
 * so adding an old commitment does not produce years of phantom arrears.
 */
function scheduleDue(
  occurrencesIn: (from: string, to: string) => string[],
  period: number,
  paid: Set<string>,
  today: string,
  trackedSince: string,
): DueInfo {
  const span = Math.max(period, 1);
  const back = addMonths(today, -span - 1);
  const ahead = addMonths(today, span * 3 + 1);
  const occ = occurrencesIn(back, ahead);
  const past = occ.filter((d) => d <= today);
  const future = occ.filter((d) => d > today);
  const lastPast = past.length ? past[past.length - 1] : null;
  const lastPaid = [...occ].reverse().find((d) => paid.has(d)) ?? null;

  if (lastPast && !paid.has(lastPast) && lastPast >= trackedSince) {
    return {
      due: lastPast,
      status: lastPast === today ? "due_today" : "overdue",
      daysUntil: diffDays(today, lastPast),
      lastPaid,
    };
  }
  const nextUnpaid = future.find((d) => !paid.has(d)) ?? null;
  if (!nextUnpaid) return { due: null, status: lastPaid ? "paid" : "ended", daysUntil: null, lastPaid };
  const currentCyclePaid =
    (lastPast !== null && paid.has(lastPast) && ymOf(lastPast) === ymOf(today)) || future.some((d) => d < nextUnpaid && paid.has(d));
  return {
    due: nextUnpaid,
    status: currentCyclePaid ? "paid" : "upcoming",
    daysUntil: diffDays(today, nextUnpaid),
    lastPaid,
  };
}

export function commitmentDue(c: Commitment, payments: Payment[], today: string): DueInfo {
  const paid = paidSet(payments, "commitment", c.id);
  const trackedSince = c.createdAt.slice(0, 10);
  if (c.frequency === "once") {
    if (paid.has(c.dueDate) || (isAutoPaid(c) && c.dueDate < today)) return { due: null, status: "paid", daysUntil: null, lastPaid: c.dueDate };
    const days = diffDays(today, c.dueDate);
    return {
      due: c.dueDate,
      status: days < 0 ? "overdue" : days === 0 ? "due_today" : "upcoming",
      daysUntil: days,
      lastPaid: null,
    };
  }
  if (!c.active) return { due: null, status: "ended", daysUntil: null, lastPaid: null };
  if (isAutoPaid(c)) {
    for (const d of commitmentOccurrences(c, addMonths(today, -commitmentPeriod(c) - 1), today)) if (d < today) paid.add(d);
  }
  return scheduleDue((from, to) => commitmentOccurrences(c, from, to), commitmentPeriod(c), paid, today, trackedSince);
}

// ── Subscriptions ───────────────────────────────────────────────────────────

export function subscriptionPeriod(s: Pick<Subscription, "billingCycle">): number {
  return s.billingCycle === "annual" ? 12 : s.billingCycle === "quarterly" ? 3 : 1;
}

export function subscriptionMonthly(s: Pick<Subscription, "price" | "billingCycle">): number {
  return round2(s.price / subscriptionPeriod(s));
}

export function subscriptionAnnual(s: Pick<Subscription, "price" | "billingCycle">): number {
  return round2((s.price * 12) / subscriptionPeriod(s));
}

/** Next renewal on or after today. */
export function nextRenewal(s: Subscription, today: string): string | null {
  if (s.status !== "active") return null;
  const period = subscriptionPeriod(s);
  const occ = occurrencesBetween(s.renewalDate, period, today, addMonths(today, period + 1));
  return occ[0] ?? null;
}

/** Whether the subscription was being paid for during the given month. */
export function subscriptionActiveInMonth(s: Subscription, ym: string): boolean {
  if (s.startDate && s.startDate > monthEnd(ym)) return false;
  if (s.cancelledDate) return s.cancelledDate >= monthStart(ym);
  return s.status === "active";
}

export function subscriptionMonthCost(s: Subscription, ym: string): number {
  return subscriptionActiveInMonth(s, ym) ? subscriptionMonthly(s) : 0;
}

// ── Recurring transactions ──────────────────────────────────────────────────

/** Dates on which a recurring transaction should be posted after its first entry, up to `until`. */
export function recurringDates(firstDate: string, recurrence: string, until: string): string[] {
  const out: string[] = [];
  if (recurrence === "weekly") {
    for (let i = 1; i < 1000; i++) {
      const { y, m, d } = parts(firstDate);
      const t = new Date(Date.UTC(y, m - 1, d + 7 * i));
      const date = toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
      if (date > until) break;
      out.push(date);
    }
    return out;
  }
  const step = recurrence === "yearly" ? 12 : 1;
  for (let i = 1; i < 600; i++) {
    const date = addMonths(firstDate, step * i);
    if (date > until) break;
    out.push(date);
  }
  return out;
}

export { daysInMonth };
