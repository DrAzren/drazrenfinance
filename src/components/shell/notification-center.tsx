"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BellOff,
  CalendarClock,
  CheckCheck,
  FileText,
  Landmark,
  PieChart,
  ReceiptText,
  Repeat,
  ShieldAlert,
  Target,
  TrendingUp,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Notification } from "@/db/schema";
import { request, useRefresh } from "@/lib/client/api";
import { Button, EmptyState, IconButton, cn } from "@/components/ui/primitives";

const TYPE_ICON: Record<string, LucideIcon> = {
  bill: CalendarClock,
  annual: ShieldAlert,
  renewal: Repeat,
  budget: PieChart,
  unusual: TrendingUp,
  review: FileText,
  receipt: ReceiptText,
  tax: Landmark,
  goal: Target,
};

const SEVERITY: Record<string, string> = {
  info: "bg-info-soft text-info",
  success: "bg-good-soft text-good",
  warning: "bg-warning-soft text-warning",
  critical: "bg-critical-soft text-critical",
};

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days}d ago` : `${Math.round(days / 30)}mo ago`;
}

export function NotificationCenter({ open, onClose, notifications }: { open: boolean; onClose: () => void; notifications: Notification[] }) {
  const refresh = useRefresh();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  async function act(action: "read" | "dismiss", ids?: string[]) {
    await request("/api/notifications", { method: "PATCH", body: { action, ids } }).catch(() => {});
    await refresh();
  }

  if (!mounted) return null;
  const unread = notifications.filter((n) => !n.readAt).length;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75]">
          <motion.div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            role="dialog"
            aria-label="Notifications"
            className="absolute inset-y-0 right-0 flex w-full max-w-[420px] flex-col border-l border-line-strong bg-surface shadow-float"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 40 }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="text-[17px] font-semibold tracking-tight text-ink">Notifications</h2>
                <p className="text-[12.5px] text-ink-2">{unread ? `${unread} unread` : "You are all caught up"}</p>
              </div>
              <div className="flex items-center gap-1">
                {unread > 0 && (
                  <Button size="sm" variant="ghost" icon={<CheckCheck className="size-3.5" />} onClick={() => act("read")}>
                    Mark all read
                  </Button>
                )}
                <IconButton label="Close" size="sm" onClick={onClose}>
                  <X className="size-4" />
                </IconButton>
              </div>
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto p-3">
              {notifications.length === 0 ? (
                <EmptyState
                  icon={<BellOff className="size-5" />}
                  title="Nothing needs your attention"
                  description="Bill reminders, budget alerts, renewals and tax prompts will appear here."
                />
              ) : (
                <ul className="flex flex-col gap-1.5">
                  <AnimatePresence initial={false}>
                    {notifications.map((n) => {
                      const Icon = TYPE_ICON[n.type] ?? AlertTriangle;
                      return (
                        <motion.li
                          key={n.id}
                          layout
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: 60 }}
                          transition={{ duration: 0.2 }}
                          className={cn("group relative rounded-2xl border p-3.5 transition-colors", n.readAt ? "border-transparent hover:bg-glass" : "border-line bg-glass")}
                        >
                          <div className="flex gap-3">
                            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", SEVERITY[n.severity] ?? SEVERITY.info)}>
                              <Icon className="size-[17px]" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start gap-2">
                                <p className={cn("flex-1 text-[13.5px] leading-snug text-ink", !n.readAt && "font-semibold")}>{n.title}</p>
                                {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-emerald" aria-label="Unread" />}
                              </div>
                              {n.body && <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{n.body}</p>}
                              <div className="mt-2 flex items-center gap-3 text-[12px]">
                                <span className="text-ink-3">{timeAgo(n.createdAt)}</span>
                                {n.href && (
                                  <Link
                                    href={n.href}
                                    onClick={() => {
                                      if (!n.readAt) void act("read", [n.id]);
                                      onClose();
                                    }}
                                    className="font-medium text-emerald-bright hover:underline"
                                  >
                                    View
                                  </Link>
                                )}
                                <button type="button" onClick={() => act("dismiss", [n.id])} className="text-ink-3 hover:text-ink">
                                  Dismiss
                                </button>
                              </div>
                            </div>
                          </div>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              )}
            </div>
            {notifications.length > 0 && (
              <div className="flex items-center justify-between border-t border-line px-5 py-3">
                <Link href="/settings#notifications" onClick={onClose} className="text-[12.5px] text-ink-2 hover:text-ink">
                  Notification preferences
                </Link>
                <Button size="sm" variant="ghost" onClick={() => act("dismiss")}>
                  Dismiss all
                </Button>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
