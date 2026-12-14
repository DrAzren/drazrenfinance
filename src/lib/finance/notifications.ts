import { addMonthsYM, formatDate, monthLabel, parts, ymOf } from "./dates";
import { formatRM } from "./format";
import { unusualSpending, goalPlan } from "./insights";
import { budgetStatuses, upcomingPayments, type Dataset } from "./summary";

export type NotificationDraft = {
  type: "bill" | "annual" | "renewal" | "budget" | "unusual" | "review" | "receipt" | "tax" | "goal";
  severity: "info" | "success" | "warning" | "critical";
  title: string;
  body: string;
  href: string;
  /** Stable identifier: the same event always produces the same key, so it is only stored once */
  dedupeKey: string;
};

/**
 * Derives every notification that should currently exist from the recorded data.
 * Pure and repeatable — the server stores drafts whose `dedupeKey` it has not seen before.
 */
export function buildNotifications(data: Dataset, today: string): NotificationDraft[] {
  const prefs = data.settings.notifications;
  const ym = ymOf(today);
  const out: NotificationDraft[] = [];

  // Upcoming and overdue payments
  const horizon = Math.max(prefs.billLeadDays, prefs.renewalLeadDays, prefs.annualLeadDays, 30);
  for (const p of upcomingPayments(data, today, horizon)) {
    const isAnnual = p.frequencyMonths >= 6 || p.frequencyMonths === 0;
    if (p.source === "subscription") {
      if (!prefs.renewals || p.daysUntil > prefs.renewalLeadDays) continue;
      out.push({
        type: "renewal",
        severity: "info",
        title: `${p.name} renews ${p.daysUntil === 0 ? "today" : `on ${formatDate(p.due, { year: false })}`}`,
        body: `${formatRM(p.amount)} will be charged. Cancel before then if you no longer need it.`,
        href: "/subscriptions",
        dedupeKey: `renewal:${p.id}:${p.due}`,
      });
      continue;
    }
    const lead = p.reminderDays >= 0 ? p.reminderDays : isAnnual ? prefs.annualLeadDays : prefs.billLeadDays;
    const effectiveLead = isAnnual ? Math.max(lead, prefs.annualLeadDays) : lead;
    if (p.reminderDays < 0) continue; // reminders switched off for this commitment
    if (isAnnual ? !prefs.annual : !prefs.bills) continue;
    if (p.status === "overdue") {
      out.push({
        type: isAnnual ? "annual" : "bill",
        severity: "critical",
        title: `${p.name} is overdue`,
        body: `${formatRM(p.amount)} was due on ${formatDate(p.due)}. Mark it as paid once settled.`,
        href: "/commitments",
        dedupeKey: `overdue:${p.id}:${p.due}`,
      });
    } else if (p.daysUntil <= effectiveLead) {
      out.push({
        type: isAnnual ? "annual" : "bill",
        severity: p.daysUntil <= 2 ? "warning" : "info",
        title: `${p.name} due ${p.daysUntil === 0 ? "today" : p.daysUntil === 1 ? "tomorrow" : `in ${p.daysUntil} days`}`,
        body: `${formatRM(p.amount)} on ${formatDate(p.due)}${isAnnual && p.frequencyMonths > 0 ? " — a periodic payment, make sure the funds are set aside." : "."}`,
        href: "/commitments",
        dedupeKey: `due:${p.id}:${p.due}`,
      });
    }
  }

  // Budgets
  if (prefs.budgets) {
    for (const b of budgetStatuses(data, ym)) {
      if (b.level === "ok") continue;
      const threshold = b.level === "over" ? 100 : b.level === "warn90" ? 90 : 75;
      out.push({
        type: "budget",
        severity: b.level === "over" ? "critical" : "warning",
        title:
          b.level === "over"
            ? `${b.budget.category} budget exceeded`
            : `${b.budget.category} budget ${threshold}% used`,
        body:
          b.level === "over"
            ? `${formatRM(b.spent)} spent against a budget of ${formatRM(b.budget.amount)} for ${monthLabel(ym, true)}.`
            : `${formatRM(b.spent)} of ${formatRM(b.budget.amount)} used with ${formatRM(b.remaining)} left for ${monthLabel(ym, true)}.`,
        href: "/budgets",
        dedupeKey: `budget:${b.budget.category}:${ym}:${threshold}`,
      });
    }
  }

  // Unusual spending
  if (prefs.unusual) {
    for (const u of unusualSpending(data.expenses, ym)) {
      out.push({
        type: "unusual",
        severity: "warning",
        title: u.title,
        body: u.detail,
        href: "/transactions",
        dedupeKey: u.expenseId ? `unusual:tx:${u.expenseId}` : `unusual:cat:${u.category}:${ym}`,
      });
    }
  }

  // Monthly review ready for the month just ended (if it has any data)
  if (prefs.monthlyReview) {
    const prev = addMonthsYM(ym, -1);
    const hasData = data.incomes.some((i) => ymOf(i.date) === prev) || data.expenses.some((e) => ymOf(e.date) === prev);
    if (hasData) {
      out.push({
        type: "review",
        severity: "info",
        title: `Your ${monthLabel(prev, true)} review is ready`,
        body: "See how the month went and what to adjust next.",
        href: `/advisor?review=${prev}`,
        dedupeKey: `review:${prev}`,
      });
    }
  }

  // Missing receipts: tax-deductible expenses, and larger expenses, without a document
  if (prefs.missingReceipts) {
    const withReceipt = new Set(data.receipts.filter((r) => r.linkedType === "expense" && r.linkedId).map((r) => r.linkedId as string));
    const since = `${Number(ym.slice(0, 4)) - 1}-01-01`;
    const missingTax = data.expenses.filter((e) => e.taxDeductible && e.date >= since && !withReceipt.has(e.id));
    if (missingTax.length) {
      const total = missingTax.reduce((t, e) => t + e.amount, 0);
      out.push({
        type: "receipt",
        severity: "warning",
        title: `${missingTax.length} tax-deductible expense${missingTax.length === 1 ? "" : "s"} without a receipt`,
        body: `${formatRM(total)} of potential relief has no supporting document yet. LHDN can ask for receipts for up to 7 years.`,
        href: "/tax",
        dedupeKey: `receipt:tax:${ym}:${missingTax.length}`,
      });
    }
    const big = data.expenses.filter((e) => !e.taxDeductible && ymOf(e.date) === ym && e.amount >= prefs.missingReceiptMin && !withReceipt.has(e.id));
    if (big.length >= 3) {
      out.push({
        type: "receipt",
        severity: "info",
        title: `${big.length} larger expenses this month have no receipt`,
        body: `Expenses of ${formatRM(prefs.missingReceiptMin, { decimals: false })} or more are worth keeping a receipt for.`,
        href: "/receipts",
        dedupeKey: `receipt:big:${ym}:${Math.floor(big.length / 3)}`,
      });
    }
  }

  // Tax-filing season (Malaysia: e-Filing opens 1 March for the previous year of assessment)
  if (prefs.tax) {
    const { y, m } = parts(today);
    if (m >= 1 && m <= 4) {
      out.push({
        type: "tax",
        severity: m >= 3 ? "warning" : "info",
        title: `Prepare your YA ${y - 1} tax filing`,
        body:
          m >= 3
            ? "e-Filing is open. Review your relief summary and checklist, and confirm the deadline for your form type with LHDN."
            : "e-Filing usually opens on 1 March. Collect your EA form and annual statements, and check your receipts.",
        href: "/tax",
        dedupeKey: `tax:prep:${y - 1}:${m >= 3 ? "open" : "early"}`,
      });
    }
    if (m === 12) {
      out.push({
        type: "tax",
        severity: "info",
        title: `Last month to use YA ${y} reliefs`,
        body: "Relief limits reset on 1 January. Check which categories still have unused allowance.",
        href: "/tax",
        dedupeKey: `tax:yearend:${y}`,
      });
    }
  }

  // Goals
  if (prefs.goals) {
    for (const g of data.goals) {
      const plan = goalPlan(g, today);
      if (plan.status === "achieved" && g.targetAmount > 0) {
        out.push({
          type: "goal",
          severity: "success",
          title: `Goal reached: ${g.name}`,
          body: `You have saved ${formatRM(g.currentAmount)} of ${formatRM(g.targetAmount)}.`,
          href: "/goals",
          dedupeKey: `goal:achieved:${g.id}`,
        });
      } else if (plan.status === "behind" && plan.requiredMonthly !== null) {
        out.push({
          type: "goal",
          severity: "info",
          title: `${g.name} is behind schedule`,
          body: `Reaching it by ${formatDate(g.targetDate)} needs ${formatRM(plan.requiredMonthly)} a month; you plan ${formatRM(g.monthlyContribution)}.`,
          href: "/goals",
          dedupeKey: `goal:behind:${g.id}:${ym}`,
        });
      }
    }
  }

  return out;
}
