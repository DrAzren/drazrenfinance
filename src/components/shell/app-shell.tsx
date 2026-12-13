"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  FileBarChart,
  FlaskConical,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Plus,
  ReceiptText,
  Repeat,
  Settings,
  Sparkles,
  Sun,
  Target,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { NAV_ITEMS } from "@/lib/constants";
import { errorMessage, request, useAppData, useRefresh } from "@/lib/client/api";
import { BrandLockup, BrandMark } from "./brand";
import { NotificationCenter } from "./notification-center";
import { Button, IconButton, cn } from "@/components/ui/primitives";
import { BrandLoader } from "@/components/ui/motion";
import { useConfirm, useToast } from "@/components/ui/overlay";
import { FormsContext, type FormRequest } from "@/components/forms/forms-context";
import { FormHost } from "@/components/forms/form-host";

const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard,
  ArrowLeftRight,
  CalendarClock,
  Repeat,
  PieChart,
  Landmark,
  ReceiptText,
  Target,
  Sparkles,
  FileBarChart,
  Settings,
};

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({ pathname, onNavigate, layoutId }: { pathname: string; onNavigate?: () => void; layoutId: string }) {
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV_ITEMS.map((item) => {
        const Icon = ICONS[item.icon];
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors",
              active ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-xl border border-line bg-glass-strong"
                transition={{ type: "spring", stiffness: 420, damping: 36 }}
              />
            )}
            <Icon className={cn("relative size-[18px] shrink-0 transition-colors", active ? "text-emerald-bright" : "text-ink-3 group-hover:text-ink-2")} />
            <span className="relative">{item.label}</span>
            {item.href === "/advisor" && <span className="relative ml-auto rounded-full bg-gold-soft px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wider text-gold">AI</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function useTheme(saved: "dark" | "light" | undefined) {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    const local = (typeof localStorage !== "undefined" && localStorage.getItem("daf-theme")) as "dark" | "light" | null;
    const initial = local ?? saved ?? "dark";
    setTheme(initial);
    apply(initial);
  }, [saved]);
  function apply(next: "dark" | "light") {
    if (next === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem("daf-theme", next);
    } catch {}
  }
  return {
    theme,
    toggle() {
      const next = theme === "dark" ? "light" : "dark";
      setTheme(next);
      apply(next);
      request("/api/settings", { method: "PATCH", body: { settings: { theme: next } } }).catch(() => {});
    },
  };
}

const QUICK_ACTIONS: { kind: FormRequest["kind"]; label: string; icon: LucideIcon; tone: string }[] = [
  { kind: "expense", label: "Add Expense", icon: ArrowUpRight, tone: "text-gold" },
  { kind: "income", label: "Add Income", icon: ArrowDownLeft, tone: "text-emerald-bright" },
  { kind: "commitment", label: "Add Commitment", icon: CalendarClock, tone: "text-info" },
  { kind: "subscription", label: "Add Subscription", icon: Repeat, tone: "text-info" },
  { kind: "receipt", label: "Upload Receipt", icon: ReceiptText, tone: "text-ink" },
];

function QuickAdd({ onPick }: { onPick: (kind: FormRequest["kind"]) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="no-print fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-3 sm:bottom-8 sm:right-8">
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="fixed inset-0 -z-10 bg-black/40 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <div className="flex flex-col items-end gap-2" role="menu" aria-label="Quick add">
              {QUICK_ACTIONS.map((a, i) => (
                <motion.button
                  key={a.kind}
                  role="menuitem"
                  type="button"
                  initial={{ opacity: 0, y: 14, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  transition={{ duration: 0.22, delay: (QUICK_ACTIONS.length - 1 - i) * 0.035, ease: [0.16, 1, 0.3, 1] }}
                  onClick={() => {
                    setOpen(false);
                    onPick(a.kind);
                  }}
                  className="flex items-center gap-3 rounded-2xl border border-line-strong bg-surface-2 py-2.5 pl-4 pr-3 text-sm font-medium text-ink shadow-float transition-colors hover:bg-surface-3"
                >
                  {a.label}
                  <span className={cn("flex size-8 items-center justify-center rounded-xl bg-glass-strong", a.tone)}>
                    <a.icon className="size-4" />
                  </span>
                </motion.button>
              ))}
            </div>
          </>
        )}
      </AnimatePresence>
      <motion.button
        type="button"
        aria-label={open ? "Close quick add" : "Quick add"}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        whileTap={{ scale: 0.92 }}
        whileHover={{ scale: 1.05 }}
        className="flex size-14 items-center justify-center rounded-full bg-emerald text-on-accent shadow-[0_14px_40px_-10px_var(--emerald)]"
      >
        <motion.span animate={{ rotate: open ? 45 : 0 }} transition={{ type: "spring", stiffness: 400, damping: 22 }}>
          <Plus className="size-6" strokeWidth={2.4} />
        </motion.span>
      </motion.button>
    </div>
  );
}

function DemoBanner() {
  const refresh = useRefresh();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function remove() {
    const ok = await confirm({
      title: "Remove demo data?",
      body: "Every sample record will be deleted. Anything you have entered yourself is kept.",
      confirmLabel: "Remove demo data",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await request("/api/demo", { method: "DELETE" });
      await refresh();
      toast.success("Demo data removed", "You are now looking at your own records only.");
    } catch (err) {
      toast.error("Could not remove demo data", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="no-print mb-5 flex flex-col gap-3 rounded-2xl border border-gold/30 bg-gold-soft px-4 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <FlaskConical className="size-[18px] shrink-0 text-gold" />
        <p className="text-[13px] leading-snug text-ink">
          <span className="mr-2 rounded-md bg-gold/20 px-1.5 py-0.5 text-[10.5px] font-bold tracking-widest text-gold">DEMO DATA</span>
          The figures shown include sample records for preview. Remove them before recording your real finances.
        </p>
      </div>
      <Button size="sm" variant="gold" loading={busy} onClick={remove} icon={<Trash2 className="size-3.5" />}>
        Remove demo data
      </Button>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const app = useAppData();
  const [drawer, setDrawer] = useState(false);
  const [bell, setBell] = useState(false);
  const [form, setForm] = useState<FormRequest | null>(null);
  const { theme, toggle } = useTheme(app.data?.data.settings.theme);
  const toast = useToast();

  useEffect(() => setDrawer(false), [pathname]);

  // Float newly raised alerts as toasts (and as browser notifications when enabled).
  const seen = useRef<Set<string> | null>(null);
  const notifications = app.data?.notifications;
  const browserAlerts = app.data?.data.settings.notifications.browser;
  useEffect(() => {
    if (!notifications) return;
    if (seen.current === null) {
      seen.current = new Set(notifications.map((n) => n.id));
      return;
    }
    const fresh = notifications.filter((n) => !seen.current!.has(n.id) && !n.readAt);
    for (const n of fresh.slice(0, 3)) {
      if (n.severity === "critical") toast.error(n.title, n.body);
      else if (n.severity === "warning") toast.warning(n.title, n.body);
      else if (n.severity === "success") toast.success(n.title, n.body);
      else toast.info(n.title, n.body);
      if (browserAlerts && typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          new Notification(n.title, { body: n.body, tag: n.id });
        } catch {}
      }
    }
    for (const n of notifications) seen.current.add(n.id);
  }, [notifications, browserAlerts, toast]);

  const unread = useMemo(() => (notifications ?? []).filter((n) => !n.readAt).length, [notifications]);
  const forms = useMemo(() => ({ openForm: (req: FormRequest) => setForm(req) }), []);

  async function logout() {
    await request("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  }

  const userCard = app.data && (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-glass p-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-soft text-[13px] font-semibold text-emerald-bright">
        {app.data.user.name
          .split(" ")
          .map((p) => p[0])
          .slice(0, 2)
          .join("")
          .toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink">{app.data.user.name}</p>
        <p className="truncate text-[11.5px] text-ink-3">{app.data.user.email}</p>
      </div>
      <IconButton label="Sign out" size="sm" onClick={logout}>
        <LogOut className="size-4" />
      </IconButton>
    </div>
  );

  return (
    <FormsContext.Provider value={forms}>
      <div className="flex min-h-dvh">
        {/* Desktop sidebar */}
        <aside className="no-print sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col border-r border-line bg-surface/40 px-4 py-5 backdrop-blur-xl lg:flex">
          <Link href="/" className="mb-7 px-2">
            <BrandLockup />
          </Link>
          <div className="scroll-thin -mx-1 flex-1 overflow-y-auto px-1">
            <NavList pathname={pathname} layoutId="nav-active-desktop" />
          </div>
          <div className="pt-4">{userCard}</div>
        </aside>

        {/* Mobile drawer */}
        <AnimatePresence>
          {drawer && (
            <div className="fixed inset-0 z-[70] lg:hidden">
              <motion.div
                className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setDrawer(false)}
              />
              <motion.aside
                className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col border-r border-line-strong bg-surface px-4 py-5"
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", stiffness: 380, damping: 38 }}
              >
                <div className="mb-6 flex items-center justify-between px-2">
                  <BrandLockup compact />
                  <IconButton label="Close menu" size="sm" onClick={() => setDrawer(false)}>
                    <X className="size-4" />
                  </IconButton>
                </div>
                <div className="scroll-thin flex-1 overflow-y-auto">
                  <NavList pathname={pathname} onNavigate={() => setDrawer(false)} layoutId="nav-active-mobile" />
                </div>
                <div className="pt-4">{userCard}</div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-40 flex h-16 items-center gap-2 border-b border-line bg-bg/70 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
            <IconButton label="Open menu" className="lg:hidden" onClick={() => setDrawer(true)}>
              <Menu className="size-5" />
            </IconButton>
            <Link href="/" className="lg:hidden" aria-label="Dashboard">
              <BrandMark size={30} />
            </Link>
            <div className="hidden min-w-0 lg:block">
              <p className="truncate text-[13px] text-ink-2">
                {app.data ? (
                  <>
                    {greeting()}, <span className="font-medium text-ink">{app.data.user.name.split(" ").slice(0, 2).join(" ")}</span>
                  </>
                ) : (
                  " "
                )}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-1">
              <IconButton label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={toggle}>
                {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
              </IconButton>
              <div className="relative">
                <IconButton label={`Notifications${unread ? ` (${unread} unread)` : ""}`} onClick={() => setBell(true)}>
                  <Bell className="size-[18px]" />
                </IconButton>
                <AnimatePresence>
                  {unread > 0 && (
                    <motion.span
                      key="badge"
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      exit={{ scale: 0 }}
                      className="pointer-events-none absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-critical px-1 text-[10px] font-bold text-white"
                    >
                      {unread > 9 ? "9+" : unread}
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pt-8">
            {app.isLoading ? (
              <div className="flex min-h-[60dvh] items-center justify-center">
                <BrandLoader />
              </div>
            ) : app.isError || !app.data ? (
              <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 text-center">
                <p className="text-[15px] font-semibold text-ink">Your data could not be loaded</p>
                <p className="max-w-sm text-sm text-ink-2">{errorMessage(app.error)}</p>
                <Button variant="primary" onClick={() => app.refetch()}>
                  Try again
                </Button>
              </div>
            ) : (
              <>
                {app.data.hasDemoData && <DemoBanner />}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={pathname}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {children}
                  </motion.div>
                </AnimatePresence>
              </>
            )}
          </main>
        </div>
      </div>

      {app.data && (
        <>
          <QuickAdd onPick={(kind) => setForm({ kind } as FormRequest)} />
          <NotificationCenter open={bell} onClose={() => setBell(false)} notifications={app.data.notifications} />
          <FormHost request={form} onClose={() => setForm(null)} />
        </>
      )}
    </FormsContext.Provider>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kuala_Lumpur" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
