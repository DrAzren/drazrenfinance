"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  CloudUpload,
  Copy,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  FolderTree,
  Gauge,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Palette,
  Plus,
  ShieldCheck,
  Sun,
  Tags,
  Trash2,
  Unplug,
  Upload,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { APP_NAME, TIMEZONE } from "@/lib/constants";
import { errorMessage, request, useAppData, useRefresh, useRemove, useSave, type AppData } from "@/lib/client/api";
import type { NotificationPrefs } from "@/lib/settings";
import { formatRM } from "@/lib/finance/format";
import { MONTHS_LONG, parts } from "@/lib/finance/dates";
import { Badge, Button, Card, CardHeader, Divider, Field, Input, MoneyInput, Notice, PageHeader, Segmented, Select, Switch, cn } from "@/components/ui/primitives";
import { useConfirm, useToast } from "@/components/ui/overlay";
import { FormGrid } from "@/components/forms/shared";

const SECTIONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "finance", label: "Financial settings", icon: Gauge },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "ai", label: "AI Advisor", icon: Bot },
  { id: "drive", label: "Google Drive", icon: Cloud },
  { id: "categories", label: "Custom categories", icon: Tags },
  { id: "data", label: "Data & backup", icon: Database },
  { id: "security", label: "Security", icon: ShieldCheck },
];

/** PATCHes profile or preference changes, then reloads the snapshot so every screen follows. */
function useSettingsPatch() {
  const refresh = useRefresh();
  return async (body: Record<string, unknown>) => {
    await request("/api/settings", { method: "PATCH", body });
    await refresh();
  };
}

function Section({ id, icon: Icon, title, subtitle, action, children }: { id: string; icon: LucideIcon; title: string; subtitle?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-soft text-emerald-bright">
                <Icon className="size-4" />
              </span>
              {title}
            </span>
          }
          subtitle={subtitle}
          action={action}
        />
        {children}
      </Card>
    </section>
  );
}

export default function SettingsPage() {
  const app = useAppData().data!;
  const refresh = useRefresh();
  const toast = useToast();
  const [driveError, setDriveError] = useState<string | null>(null);
  const [active, setActive] = useState("profile");
  const handled = useRef(false);

  // Results of the Google sign-in round trip arrive as query parameters; show them once, then tidy the URL.
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const params = new URLSearchParams(window.location.search);
    const error = params.get("drive_error");
    const connected = params.get("drive_connected") === "1";
    if (error) {
      setDriveError(error);
      toast.error("Google Drive was not connected", error);
    } else if (connected) {
      if (params.get("drive_folders") === "0") {
        toast.warning("Google Drive connected", "The folders could not be created yet. They will be created with the first upload.");
      } else {
        toast.success("Google Drive connected", "Your DR AZREN FINANCE folders are ready.");
      }
      void refresh();
    }
    if (error || connected) window.history.replaceState(null, "", "/settings#drive");
    const hash = window.location.hash.slice(1);
    if (hash) {
      setActive(hash);
      requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
    }
    const onHash = () => {
      const next = window.location.hash.slice(1);
      if (next) setActive(next);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <PageHeader title="Settings" description="Your profile, preferences, integrations and data. Changes are saved to your private database on this server." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[212px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="lg:sticky lg:top-24 lg:self-start">
          <ul className="scroll-thin flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {SECTIONS.map((s) => (
              <li key={s.id} className="shrink-0">
                <a
                  href={`#${s.id}`}
                  onClick={() => setActive(s.id)}
                  className={cn(
                    "flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-medium transition-colors",
                    active === s.id ? "bg-glass-strong text-ink" : "text-ink-2 hover:bg-glass hover:text-ink",
                  )}
                >
                  <s.icon className={cn("size-4", active === s.id ? "text-emerald-bright" : "text-ink-3")} />
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-5">
          <ProfileSection app={app} />
          <AppearanceSection app={app} />
          <FinanceSection app={app} />
          <NotificationsSection app={app} />
          <AiSection app={app} />
          <DriveSection app={app} error={driveError} onDismissError={() => setDriveError(null)} />
          <CategoriesSection app={app} />
          <DataSection app={app} />
          <SecuritySection />
          <p className="px-1 text-[12px] leading-relaxed text-ink-3">
            {APP_NAME} · Currency: Malaysian Ringgit (RM) · Dates and reminders use {TIMEZONE.replace("_", " ")} time.
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Profile ─────────────────────────────────────────────────────────────────
function ProfileSection({ app }: { app: AppData }) {
  const patch = useSettingsPatch();
  const toast = useToast();
  const [name, setName] = useState(app.user.name);
  const [email, setEmail] = useState(app.user.email);
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== app.user.name || email.trim().toLowerCase() !== app.user.email;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await patch({ name: name.trim(), email: email.trim() });
      toast.success("Profile updated");
    } catch (err) {
      toast.error("Could not update your profile", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section id="profile" icon={UserRound} title="Profile" subtitle="Your name appears in the app and on exported reports. The email address is your sign-in.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormGrid>
          <Field label="Name" htmlFor="profile-name">
            <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoComplete="name" />
          </Field>
          <Field label="Email address" htmlFor="profile-email">
            <Input id="profile-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} required autoComplete="email" />
          </Field>
        </FormGrid>
        <div>
          <Button type="submit" variant="primary" loading={busy} disabled={!dirty || !name.trim() || !email.trim()}>
            Save profile
          </Button>
        </div>
      </form>
    </Section>
  );
}

// ── Appearance ──────────────────────────────────────────────────────────────
function AppearanceSection({ app }: { app: AppData }) {
  const patch = useSettingsPatch();
  const toast = useToast();
  const [theme, setTheme] = useState<"dark" | "light">(app.data.settings.theme);

  // The shell applies the theme from this device's saved choice first, so mirror that here.
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, [app.data.settings.theme]);

  async function choose(next: "dark" | "light") {
    setTheme(next);
    if (next === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem("daf-theme", next);
    } catch {
      /* private browsing: the server copy still applies */
    }
    try {
      await patch({ settings: { theme: next } });
    } catch (err) {
      toast.error("The theme could not be saved to your profile", errorMessage(err));
    }
  }

  return (
    <Section id="appearance" icon={Palette} title="Appearance" subtitle="Dark is the primary theme. Light mode is available for bright rooms and printing.">
      <Segmented
        label="Theme"
        value={theme}
        onChange={choose}
        options={[
          {
            value: "dark",
            label: (
              <span className="inline-flex items-center gap-2">
                <Moon className="size-3.5" /> Dark
              </span>
            ),
          },
          {
            value: "light",
            label: (
              <span className="inline-flex items-center gap-2">
                <Sun className="size-3.5" /> Light
              </span>
            ),
          },
        ]}
      />
    </Section>
  );
}

// ── Financial settings ──────────────────────────────────────────────────────
function FinanceSection({ app }: { app: AppData }) {
  const patch = useSettingsPatch();
  const toast = useToast();
  const s = app.data.settings;
  const [savings, setSavings] = useState(String(s.otherSavings));
  const [months, setMonths] = useState(String(s.emergencyFundMonths));
  const [taxYear, setTaxYear] = useState(String(s.taxYear));
  const [busy, setBusy] = useState(false);
  const years = useMemo(() => {
    const set = new Set(app.data.taxCategories.map((c) => c.year));
    set.add(s.taxYear);
    return [...set].sort((a, b) => b - a);
  }, [app.data.taxCategories, s.taxYear]);
  const goalsTotal = app.data.goals.reduce((t, g) => t + g.currentAmount, 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const otherSavings = savings.trim() === "" ? 0 : Math.round(Number(savings) * 100) / 100;
    const emergencyFundMonths = Number(months);
    if (!Number.isFinite(otherSavings) || otherSavings < 0) return toast.error("Enter a savings balance of zero or more");
    if (!Number.isFinite(emergencyFundMonths) || emergencyFundMonths < 1 || emergencyFundMonths > 36) return toast.error("Emergency fund target must be between 1 and 36 months");
    setBusy(true);
    try {
      await patch({ settings: { otherSavings, emergencyFundMonths, taxYear: Number(taxYear) } });
      toast.success("Financial settings saved");
    } catch (err) {
      toast.error("Could not save", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section id="finance" icon={Gauge} title="Financial settings" subtitle="Figures the app cannot work out from your transactions.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormGrid>
          <Field
            label="Other savings balance"
            htmlFor="fin-savings"
            hint={`Savings held outside your goals (bank accounts, ASB, Tabung Haji and so on). Total savings = this + ${formatRM(goalsTotal, { decimals: false })} saved in goals.`}
          >
            <MoneyInput id="fin-savings" value={savings} onChange={(e) => setSavings(e.target.value)} />
          </Field>
          <Field label="Emergency fund target (months)" htmlFor="fin-months" hint="How many months of essential outgoings your safety net should cover. Used by the financial health score.">
            <Input id="fin-months" type="number" min={1} max={36} step={1} value={months} onChange={(e) => setMonths(e.target.value)} />
          </Field>
          <Field label="Default tax assessment year" htmlFor="fin-taxyear" hint="The year the Tax Manager opens with. Add further years in the Tax Manager.">
            <Select id="fin-taxyear" value={taxYear} onChange={(e) => setTaxYear(e.target.value)}>
              {years.map((y) => (
                <option key={y} value={y}>
                  Assessment Year {y}
                </option>
              ))}
            </Select>
          </Field>
        </FormGrid>
        <div>
          <Button type="submit" variant="primary" loading={busy}>
            Save financial settings
          </Button>
        </div>
      </form>
    </Section>
  );
}

// ── Notifications ───────────────────────────────────────────────────────────
type ToggleKey = "bills" | "annual" | "renewals" | "budgets" | "unusual" | "monthlyReview" | "missingReceipts" | "tax" | "goals";
type NumberKey = "billLeadDays" | "annualLeadDays" | "renewalLeadDays" | "missingReceiptMin";

const TOGGLES: { key: ToggleKey; label: string; description: string; number?: { key: NumberKey; label: string; max: number; money?: boolean } }[] = [
  { key: "bills", label: "Upcoming bill payments", description: "Commitments, loan and credit card payments that are due soon or overdue.", number: { key: "billLeadDays", label: "Remind me this many days before", max: 60 } },
  { key: "annual", label: "Annual payments", description: "Insurance and other yearly or half-yearly commitments, flagged well ahead.", number: { key: "annualLeadDays", label: "Remind me this many days before", max: 120 } },
  { key: "renewals", label: "Subscription renewals", description: "Subscriptions that are about to renew.", number: { key: "renewalLeadDays", label: "Remind me this many days before", max: 60 } },
  { key: "budgets", label: "Budget alerts", description: "When a category reaches 75% or 90% of its budget, or goes over." },
  { key: "unusual", label: "Unusual spending", description: "Transactions or category totals well above your usual pattern." },
  { key: "monthlyReview", label: "Monthly financial review", description: "A prompt to review the month that has just ended." },
  { key: "missingReceipts", label: "Missing receipts", description: "Tax-tagged or larger expenses without a receipt attached.", number: { key: "missingReceiptMin", label: "Only for expenses of at least (RM)", max: 1_000_000, money: true } },
  { key: "tax", label: "Tax filing preparation", description: "Reminders ahead of the LHDN filing season to get your records in order." },
  { key: "goals", label: "Goal milestones", description: "Goals that are reached, falling behind or past their target date." },
];

function NotificationsSection({ app }: { app: AppData }) {
  const patch = useSettingsPatch();
  const toast = useToast();
  const [prefs, setPrefs] = useState<NotificationPrefs>(app.data.settings.notifications);
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({
    billLeadDays: String(app.data.settings.notifications.billLeadDays),
    annualLeadDays: String(app.data.settings.notifications.annualLeadDays),
    renewalLeadDays: String(app.data.settings.notifications.renewalLeadDays),
    missingReceiptMin: String(app.data.settings.notifications.missingReceiptMin),
  });

  async function commit(change: Partial<NotificationPrefs>) {
    const previous = prefs;
    setPrefs({ ...prefs, ...change });
    try {
      await patch({ settings: { notifications: change } });
    } catch (err) {
      setPrefs(previous);
      toast.error("Could not save the notification setting", errorMessage(err));
    }
  }

  async function commitNumber(key: NumberKey, max: number, money?: boolean) {
    const raw = Number(numbers[key]);
    const value = money ? Math.round(raw * 100) / 100 : Math.round(raw);
    if (numbers[key].trim() === "" || !Number.isFinite(value) || value < 0 || value > max) {
      setNumbers((n) => ({ ...n, [key]: String(prefs[key]) }));
      toast.error(`Enter a number between 0 and ${max.toLocaleString("en-MY")}`);
      return;
    }
    setNumbers((n) => ({ ...n, [key]: String(value) }));
    if (value !== prefs[key]) await commit({ [key]: value });
  }

  async function toggleBrowser(next: boolean) {
    if (!next) return commit({ browser: false });
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.warning("This browser does not support notifications");
      return;
    }
    let permission = Notification.permission;
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission !== "granted") {
      toast.warning("Browser notifications are blocked", "Allow notifications for this site in your browser settings, then switch this on again.");
      return;
    }
    await commit({ browser: true });
  }

  return (
    <Section id="notifications" icon={Bell} title="Notifications & reminders" subtitle="Choose what appears in the notification centre. Changes are saved as you make them.">
      <div className="flex flex-col">
        {TOGGLES.map((t, i) => (
          <div key={t.key} className={cn("py-4", i === 0 && "pt-0", i > 0 && "border-t border-line")}>
            <Switch checked={prefs[t.key]} onChange={(next) => commit({ [t.key]: next })} label={t.label} description={t.description} />
            {t.number && prefs[t.key] && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label htmlFor={`notif-${t.number.key}`} className="text-[12.5px] text-ink-2">
                  {t.number.label}
                </label>
                <Input
                  id={`notif-${t.number.key}`}
                  type="number"
                  inputMode={t.number.money ? "decimal" : "numeric"}
                  min={0}
                  max={t.number.max}
                  step={t.number.money ? "0.01" : 1}
                  className="tnum h-9 w-28"
                  value={numbers[t.number.key]}
                  onChange={(e) => setNumbers((n) => ({ ...n, [t.number!.key]: e.target.value }))}
                  onBlur={() => commitNumber(t.number!.key, t.number!.max, t.number!.money)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  }}
                />
              </div>
            )}
          </div>
        ))}
        <div className="border-t border-line pt-4">
          <Switch
            checked={prefs.browser}
            onChange={toggleBrowser}
            label="Browser notifications"
            description="Also show new alerts as a browser notification while the app is open in a tab. Your browser will ask for permission."
          />
        </div>
      </div>
    </Section>
  );
}

// ── AI Advisor ──────────────────────────────────────────────────────────────
function AiSection({ app }: { app: AppData }) {
  const ai = app.integrations.ai;
  const refresh = useRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fromEnv = ai.source === "environment";

  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    try {
      await request("/api/settings", { method: "PUT", body: { anthropicApiKey: key.trim() } });
      setKey("");
      await refresh();
      toast.success("API key saved", "It is encrypted on the server and will not be shown again.");
    } catch (err) {
      toast.error("Could not save the API key", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    const ok = await confirm({
      title: "Remove the Anthropic API key?",
      body: "The AI advisor, receipt scanning and AI tax suggestions will stop working until a key is added again. Saved conversations and reports are kept.",
      confirmLabel: "Remove key",
      danger: true,
    });
    if (!ok) return;
    setRemoving(true);
    try {
      await request("/api/settings", { method: "DELETE", body: { which: "anthropic" } });
      await refresh();
      toast.success("API key removed");
    } catch (err) {
      toast.error("Could not remove the key", errorMessage(err));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Section
      id="ai"
      icon={Bot}
      title="AI Advisor"
      subtitle="Powers the financial chat, monthly reviews and plans, receipt scanning and AI tax relief suggestions."
      action={
        ai.configured ? (
          <Badge tone="good" icon={<CheckCircle2 className="size-3" />}>
            Connected
          </Badge>
        ) : (
          <Badge tone="warning" icon={<AlertTriangle className="size-3" />}>
            Not set up
          </Badge>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {ai.configured ? (
          <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-line bg-glass p-4 text-[13px] sm:grid-cols-3">
            <div>
              <dt className="text-ink-3">API key</dt>
              <dd className="tnum mt-0.5 font-medium text-ink">{ai.keyHint}</dd>
            </div>
            <div>
              <dt className="text-ink-3">Stored in</dt>
              <dd className="mt-0.5 font-medium text-ink">{fromEnv ? "Server environment" : "Settings (encrypted)"}</dd>
            </div>
            <div>
              <dt className="text-ink-3">Model</dt>
              <dd className="mt-0.5 break-all font-medium text-ink">{ai.model}</dd>
            </div>
          </dl>
        ) : (
          <Notice tone="info" icon={<KeyRound className="size-[18px]" />} title="Add an Anthropic API key to switch on the AI features">
            Create a key in the Anthropic Console (console.anthropic.com → API keys) and paste it below. Without a key the rest of the app works normally: the
            dashboard, health score, budget recommendations and subscription checks are calculated by the app itself.
          </Notice>
        )}

        {fromEnv ? (
          <p className="text-[12.5px] leading-relaxed text-ink-2">
            The key is supplied through the server's <code className="rounded bg-glass-strong px-1 py-0.5 text-[12px]">ANTHROPIC_API_KEY</code> environment variable, which takes
            priority. Change or remove it in your server configuration.
          </p>
        ) : (
          <form onSubmit={saveKey} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label={ai.configured ? "Replace API key" : "Anthropic API key"} htmlFor="ai-key" className="flex-1">
              <Input id="ai-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" autoComplete="off" spellCheck={false} maxLength={400} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" loading={busy} disabled={key.trim().length < 20}>
                Save key
              </Button>
              {ai.configured && (
                <Button variant="danger" loading={removing} onClick={removeKey}>
                  Remove
                </Button>
              )}
            </div>
          </form>
        )}

        <ul className="flex flex-col gap-1.5 text-[12.5px] leading-relaxed text-ink-2">
          <li className="flex gap-2">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            The key is encrypted on the server and is never sent back to this browser — only the masked hint above is shown.
          </li>
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            Your financial data is sent to Anthropic's API only when you use an AI feature (asking a question, generating a report, scanning a receipt, requesting tax
            suggestions). Nothing is sent in the background.
          </li>
          <li className="flex gap-2">
            <Bot className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            A server-side refusal fallback is enabled: if the model declines a request for policy reasons, Anthropic's API retries it on its default fallback model.
          </li>
        </ul>
      </div>
    </Section>
  );
}

// ── Google Drive ────────────────────────────────────────────────────────────
type SyncResult = { attempted: number; uploaded: number; failed: { id: string; name: string; message: string }[] };

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.warning("Could not copy automatically", "Select the text and copy it by hand.");
    }
  }
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-glass py-1.5 pl-3.5 pr-1.5">
      <code className="min-w-0 flex-1 select-all break-all text-[12.5px] text-ink">{value}</code>
      <Button size="sm" onClick={copy} icon={copied ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />} aria-label={`Copy ${label}`}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function DriveGuide({ redirectUri }: { redirectUri: string }) {
  const steps: { title: string; body: ReactNode }[] = [
    {
      title: "Create a Google Cloud project",
      body: (
        <>
          Open the Google Cloud Console (console.cloud.google.com), sign in with the Google account whose Drive you want to use, and create a new project — for example
          “DR AZREN FINANCE”.
        </>
      ),
    },
    { title: "Enable the Google Drive API", body: <>In the project go to APIs &amp; Services → Library, search for “Google Drive API” and click Enable.</> },
    {
      title: "Configure the OAuth consent screen",
      body: (
        <>
          Go to APIs &amp; Services → OAuth consent screen. Choose user type <strong>External</strong>, enter an app name and your email, and add your own Google account
          under <strong>Test users</strong>. No extra scopes need to be added here.
        </>
      ),
    },
    {
      title: "Create an OAuth client ID",
      body: (
        <>
          Go to APIs &amp; Services → Credentials → Create credentials → OAuth client ID. Choose application type <strong>Web application</strong>.
        </>
      ),
    },
    {
      title: "Add this exact Authorised redirect URI",
      body: (
        <div className="flex flex-col gap-2">
          <span>Under “Authorised redirect URIs” add the address below exactly as shown, then create the client.</span>
          <CopyField value={redirectUri} label="redirect URI" />
          <span className="text-ink-3">
            If the address looks wrong (for example it shows an internal host name), set the <code className="rounded bg-glass-strong px-1 py-0.5">APP_URL</code> environment
            variable on the server to the address you use to open this app.
          </span>
        </div>
      ),
    },
    { title: "Paste the client ID and client secret below", body: <>Google shows both once the client is created. Save them here, then press Connect Google Drive.</> },
  ];
  return (
    <ol className="flex flex-col gap-3.5">
      {steps.map((step, i) => (
        <li key={step.title} className="flex gap-3">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-soft text-[12px] font-semibold text-emerald-bright">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium text-ink">{step.title}</p>
            <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">{step.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function DriveSection({ app, error, onDismissError }: { app: AppData; error: string | null; onDismissError: () => void }) {
  const drive = app.integrations.drive;
  const refresh = useRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<"sync" | "disconnect" | "remove" | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [sync, setSync] = useState<SyncResult | null>(null);
  const fromEnv = drive.source === "environment";
  const year = parts(app.today).y;
  const month = MONTHS_LONG[parts(app.today).m - 1];
  const pending = app.data.receipts.filter((r) => r.driveStatus !== "uploaded").length;

  async function saveCredentials(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await request("/api/settings", { method: "PUT", body: { googleClientId: clientId.trim(), googleClientSecret: clientSecret.trim() } });
      setClientId("");
      setClientSecret("");
      await refresh();
      toast.success("Google credentials saved", "Now press Connect Google Drive to grant access.");
    } catch (err) {
      toast.error("Could not save the credentials", errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function runSync() {
    setBusy("sync");
    setSync(null);
    try {
      const result = await request<SyncResult>("/api/drive/sync", { method: "POST" });
      setSync(result);
      await refresh();
      if (result.attempted === 0) toast.info("Nothing to upload", "Every receipt is already in Google Drive.");
      else if (result.failed.length === 0) toast.success(`${result.uploaded} receipt${result.uploaded === 1 ? "" : "s"} uploaded to Google Drive`);
      else toast.warning(`${result.uploaded} uploaded, ${result.failed.length} failed`, "See the details in Settings.");
    } catch (err) {
      await refresh();
      toast.error("The upload to Google Drive did not run", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    const ok = await confirm({
      title: "Disconnect Google Drive?",
      body: "This app's access to your Google account is revoked. Files already in your Drive stay there; new receipts will be stored in this app only until you connect again.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!ok) return;
    setBusy("disconnect");
    try {
      await request("/api/drive/disconnect", { method: "POST" });
      setSync(null);
      await refresh();
      toast.success("Google Drive disconnected");
    } catch (err) {
      toast.error("Could not disconnect", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function removeCredentials() {
    const ok = await confirm({
      title: "Remove the Google OAuth credentials?",
      body: "The saved client ID, client secret and any Google connection are deleted from this server. Files already in your Drive are not touched.",
      confirmLabel: "Remove credentials",
      danger: true,
    });
    if (!ok) return;
    setBusy("remove");
    try {
      await request("/api/settings", { method: "DELETE", body: { which: "google" } });
      setSync(null);
      await refresh();
      toast.success("Google credentials removed");
    } catch (err) {
      toast.error("Could not remove the credentials", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const credentialForm = (
    <form onSubmit={saveCredentials} className="flex flex-col gap-3">
      <FormGrid>
        <Field label="OAuth client ID" htmlFor="drive-client-id">
          <Input id="drive-client-id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234567890-abc….apps.googleusercontent.com" autoComplete="off" spellCheck={false} maxLength={400} />
        </Field>
        <Field label="OAuth client secret" htmlFor="drive-client-secret">
          <Input id="drive-client-secret" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder="GOCSPX-…" autoComplete="off" spellCheck={false} maxLength={400} />
        </Field>
      </FormGrid>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={saving} disabled={clientId.trim().length < 10 || clientSecret.trim().length < 6}>
          Save credentials
        </Button>
        <span className="text-[12px] text-ink-3">The client secret is encrypted on the server and never shown again.</span>
      </div>
    </form>
  );

  return (
    <Section
      id="drive"
      icon={Cloud}
      title="Google Drive"
      subtitle="Store the original of every receipt in your own Google Drive, filed automatically by year and month."
      action={
        drive.connected ? (
          <Badge tone="good" icon={<CheckCircle2 className="size-3" />}>
            Connected
          </Badge>
        ) : drive.configured ? (
          <Badge tone="warning" icon={<AlertTriangle className="size-3" />}>
            Not connected
          </Badge>
        ) : (
          <Badge icon={<CloudOff className="size-3" />}>Not set up</Badge>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {error && (
          <Notice
            tone="critical"
            icon={<AlertTriangle className="size-[18px]" />}
            title="Google Drive was not connected"
            action={
              <Button size="sm" variant="ghost" onClick={onDismissError} icon={<X className="size-3.5" />}>
                Dismiss
              </Button>
            }
          >
            {error}
          </Notice>
        )}

        {drive.connected ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-line bg-glass p-4">
                <p className="text-[12px] text-ink-3">Google account</p>
                <p className="mt-0.5 break-all text-sm font-medium text-ink">{drive.account?.email || "Connected account"}</p>
                {drive.account?.name && <p className="text-[12.5px] text-ink-2">{drive.account.name}</p>}
                {drive.account?.connectedAt && <p className="mt-1 text-[12px] text-ink-3">Connected {drive.account.connectedAt.slice(0, 10)}</p>}
              </div>
              <div className="rounded-2xl border border-line bg-glass p-4">
                <p className="flex items-center gap-1.5 text-[12px] text-ink-3">
                  <FolderTree className="size-3.5" /> Folder structure in your Drive
                </p>
                <pre className="mt-1.5 overflow-x-auto text-[12.5px] leading-relaxed text-ink">{`DR AZREN FINANCE/\n├── ${year}/\n│   ├── ${month}/\n│   └── …\n└── TAX DOCUMENTS/`}</pre>
              </div>
            </div>
            <p className="flex gap-2 text-[12.5px] leading-relaxed text-ink-2">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              Permission granted: <code className="rounded bg-glass-strong px-1 py-0.5 text-[12px]">drive.file</code> — this app can only see and manage the files and folders it
              creates. It cannot read anything else in your Drive.
            </p>

            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-glass p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">
                  {pending === 0 ? "Every receipt is in Google Drive" : `${pending} receipt${pending === 1 ? " is" : "s are"} not in Google Drive yet`}
                </p>
                <p className="mt-0.5 text-[12.5px] text-ink-2">
                  {pending === 0
                    ? "New receipts are uploaded as you add them."
                    : "These were added while Drive was disconnected, or their upload failed. A receipt is marked as uploaded only when Google confirms it."}
                </p>
              </div>
              <Button variant="primary" icon={<CloudUpload className="size-4" />} loading={busy === "sync"} disabled={pending === 0 || (busy !== null && busy !== "sync")} onClick={runSync}>
                Upload pending receipts to Drive
              </Button>
            </div>

            {sync && sync.attempted > 0 && (
              <Notice
                tone={sync.failed.length ? "warning" : "good"}
                icon={sync.failed.length ? <AlertTriangle className="size-[18px]" /> : <CheckCircle2 className="size-[18px]" />}
                title={`${sync.uploaded} of ${sync.attempted} receipt${sync.attempted === 1 ? "" : "s"} confirmed by Google Drive`}
              >
                {sync.failed.length > 0 && (
                  <ul className="mt-1 flex flex-col gap-1">
                    {sync.failed.map((f) => (
                      <li key={f.id}>
                        <span className="font-medium text-ink">{f.name}</span> — {f.message}
                      </li>
                    ))}
                  </ul>
                )}
              </Notice>
            )}

            <div className="flex flex-wrap gap-2">
              <Button icon={<Unplug className="size-4" />} loading={busy === "disconnect"} disabled={busy !== null && busy !== "disconnect"} onClick={disconnect}>
                Disconnect
              </Button>
              {!fromEnv && (
                <Button variant="danger" icon={<Trash2 className="size-4" />} loading={busy === "remove"} disabled={busy !== null && busy !== "remove"} onClick={removeCredentials}>
                  Remove credentials
                </Button>
              )}
            </div>
          </>
        ) : drive.configured ? (
          <>
            <Notice
              tone="warning"
              icon={<CloudOff className="size-[18px]" />}
              title="Credentials saved — Google Drive is not connected yet"
              action={
                <a href="/api/drive/connect">
                  <Button variant="primary" icon={<ExternalLink className="size-4" />}>
                    Connect Google Drive
                  </Button>
                </a>
              }
            >
              You will be taken to Google to sign in and allow access to the files this app creates. Your Google password is never seen or stored by this app. Until
              you connect, receipts are stored in this app only and are marked “Not in Drive”.
            </Notice>
            <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-line bg-glass p-4 text-[13px] sm:grid-cols-2">
              <div>
                <dt className="text-ink-3">OAuth client ID</dt>
                <dd className="mt-0.5 break-all font-medium text-ink">{drive.clientIdHint}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Stored in</dt>
                <dd className="mt-0.5 font-medium text-ink">{fromEnv ? "Server environment" : "Settings (encrypted)"}</dd>
              </div>
            </dl>
            <div>
              <p className="mb-1.5 text-[12.5px] text-ink-2">Authorised redirect URI registered with Google must be exactly:</p>
              <CopyField value={drive.redirectUri} label="redirect URI" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => setShowGuide((s) => !s)}>
                {showGuide ? "Hide setup guide" : "Show setup guide"}
              </Button>
              {!fromEnv && (
                <Button variant="danger" icon={<Trash2 className="size-4" />} loading={busy === "remove"} onClick={removeCredentials}>
                  Remove credentials
                </Button>
              )}
            </div>
            {showGuide && (
              <div className="rounded-2xl border border-line bg-glass p-4">
                <DriveGuide redirectUri={drive.redirectUri} />
                {!fromEnv && (
                  <>
                    <Divider className="my-4" />
                    <p className="mb-3 text-[13px] font-medium text-ink">Replace the saved credentials</p>
                    {credentialForm}
                  </>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <Notice tone="info" icon={<Cloud className="size-[18px]" />} title="Google Drive is not set up">
              Receipts you upload are stored securely inside this app and are clearly marked “Not in Drive”. To also keep them in your own Google Drive, connect it once
              using the steps below — it takes about ten minutes and uses Google's standard secure sign-in (OAuth). Your Google password is never seen or stored here.
            </Notice>
            <div className="rounded-2xl border border-line bg-glass p-4">
              <p className="mb-3.5 text-sm font-semibold text-ink">Connection setup</p>
              <DriveGuide redirectUri={drive.redirectUri} />
              <Divider className="my-4" />
              {credentialForm}
            </div>
          </>
        )}

        {!drive.connected && (
          <p className="text-[12px] leading-relaxed text-ink-3">
            Note: while your OAuth consent screen is in “Testing” status, Google ends the connection after about 7 days and you will need to connect again. Setting the
            publishing status to “In production” keeps it connected. The app requests only the <code>drive.file</code> permission.
          </p>
        )}
      </div>
    </Section>
  );
}

// ── Custom categories ───────────────────────────────────────────────────────
const KINDS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "commitment", label: "Commitment" },
  { value: "subscription", label: "Subscription" },
] as const;

function CategoriesSection({ app }: { app: AppData }) {
  const save = useSave("categories");
  const remove = useRemove("categories");
  const toast = useToast();
  const confirm = useConfirm();
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("expense");
  const [name, setName] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (app.categories.some((c) => c.kind === kind && c.name.toLowerCase() === trimmed.toLowerCase())) {
      toast.warning("That category already exists");
      return;
    }
    try {
      await save.mutateAsync({ values: { kind, name: trimmed } });
      setName("");
      toast.success("Category added", trimmed);
    } catch (err) {
      toast.error("Could not add the category", errorMessage(err));
    }
  }

  async function del(id: string, label: string) {
    const ok = await confirm({
      title: `Delete the category “${label}”?`,
      body: "It is removed from the category lists. Records already filed under it keep the name.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(id);
      toast.success("Category deleted");
    } catch (err) {
      toast.error("Could not delete the category", errorMessage(err));
    }
  }

  return (
    <Section id="categories" icon={Tags} title="Custom categories" subtitle="Your own categories, added to the built-in lists in every form.">
      <form onSubmit={add} className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Type" htmlFor="cat-kind" className="sm:w-44">
          <Select id="cat-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Category name" htmlFor="cat-name" className="flex-1">
          <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Clinic supplies" />
        </Field>
        <Button type="submit" variant="primary" icon={<Plus className="size-4" />} loading={save.isPending} disabled={!name.trim()}>
          Add
        </Button>
      </form>
      {app.categories.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-[13px] text-ink-3">No custom categories yet. The built-in categories are always available.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {KINDS.map((k) => {
            const items = app.categories.filter((c) => c.kind === k.value);
            if (!items.length) return null;
            return (
              <div key={k.value}>
                <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-ink-3">{k.label}</p>
                <ul className="flex flex-wrap gap-1.5">
                  {items.map((c) => (
                    <li key={c.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-glass py-1 pl-3 pr-1 text-[13px] text-ink">
                      {c.name}
                      <button
                        type="button"
                        aria-label={`Delete ${c.name}`}
                        title={`Delete ${c.name}`}
                        onClick={() => del(c.id, c.name)}
                        className="flex size-6 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-critical-soft hover:text-critical"
                      >
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

// ── Data & backup ───────────────────────────────────────────────────────────
function DataSection({ app }: { app: AppData }) {
  const refresh = useRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"load" | "remove" | "backup" | "restore" | null>(null);
  const hasRecords = app.data.incomes.length + app.data.expenses.length + app.data.commitments.length + app.data.subscriptions.length > 0;

  async function loadDemo() {
    const ok = await confirm({
      title: "Load demo data?",
      body: hasRecords
        ? "Sample records are added alongside your own. Every demo row is flagged, so it can be removed in one click without touching your real records."
        : "Eight months of sample income, expenses, commitments, subscriptions, budgets and goals are added so you can explore the app. You can remove them in one click.",
      confirmLabel: "Load demo data",
    });
    if (!ok) return;
    setBusy("load");
    try {
      await request("/api/demo", { method: "POST" });
      await refresh();
      toast.success("Demo data loaded", "A DEMO DATA banner is shown until you remove it.");
    } catch (err) {
      toast.error("Could not load the demo data", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function removeDemo() {
    const ok = await confirm({
      title: "Remove all demo data?",
      body: "Every sample record is deleted. Records you entered yourself are not affected.",
      confirmLabel: "Remove demo data",
      danger: true,
    });
    if (!ok) return;
    setBusy("remove");
    try {
      await request("/api/demo", { method: "DELETE" });
      await refresh();
      toast.success("Demo data removed");
    } catch (err) {
      toast.error("Could not remove the demo data", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function downloadBackup() {
    setBusy("backup");
    try {
      const res = await fetch("/api/backup", { credentials: "same-origin" });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error ?? `Backup failed (${res.status})`);
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `dr-azren-finance-backup-${app.today}.json`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success("Backup downloaded", "Keep the file somewhere safe — it contains your financial records.");
    } catch (err) {
      toast.error("Could not create the backup", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function restore(file: File) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toast.error("That file is not valid JSON", "Choose a backup file downloaded from this app.");
      return;
    }
    const ok = await confirm({
      title: "Restore from this backup?",
      body: `Your current financial records will be REPLACED by the contents of “${file.name}”. Receipt files and integration credentials are not part of a backup and are left as they are. This cannot be undone — download a backup of the current data first if you are unsure.`,
      confirmLabel: "Replace my data",
      danger: true,
    });
    if (!ok) return;
    setBusy("restore");
    try {
      const result = await request<{ counts: Record<string, number> }>("/api/backup", { method: "POST", body: parsed });
      await refresh();
      const total = Object.values(result.counts ?? {}).reduce((t, n) => t + n, 0);
      toast.success("Backup restored", `${total.toLocaleString("en-MY")} records were loaded.`);
    } catch (err) {
      toast.error("The backup was not restored", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section id="data" icon={Database} title="Data & backup" subtitle="Sample data for exploring the app, and a full export of your own records.">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 rounded-2xl border border-gold/25 bg-gold-soft p-4 sm:flex-row sm:items-center">
          <FlaskConical className="size-5 shrink-0 text-gold" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
              Demo data
              {app.hasDemoData ? <Badge tone="gold">DEMO DATA loaded</Badge> : <Badge>Not loaded</Badge>}
            </p>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">
              {app.hasDemoData
                ? "Sample records are currently mixed into your totals and charts. Remove them before you start recording real figures."
                : "Realistic sample records for a preview of every screen. They are clearly marked and can be removed in one click."}
            </p>
          </div>
          {app.hasDemoData ? (
            <Button variant="danger" icon={<Trash2 className="size-4" />} loading={busy === "remove"} disabled={busy !== null && busy !== "remove"} onClick={removeDemo}>
              Remove demo data
            </Button>
          ) : (
            <Button variant="gold" loading={busy === "load"} disabled={busy !== null && busy !== "load"} onClick={loadDemo}>
              Load demo data
            </Button>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-glass p-4">
          <p className="text-sm font-semibold text-ink">Backup</p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">
            A backup is a single JSON file with all your financial records: income, expenses, commitments, subscriptions, payments, budgets, goals, tax categories and
            records, custom categories and saved AI reports. Receipt files and integration credentials (API key, Google access) are deliberately not included.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" icon={<Download className="size-4" />} loading={busy === "backup"} disabled={busy !== null && busy !== "backup"} onClick={downloadBackup}>
              Download backup (JSON)
            </Button>
            <Button icon={<Upload className="size-4" />} loading={busy === "restore"} disabled={busy !== null && busy !== "restore"} onClick={() => fileInput.current?.click()}>
              Restore from backup
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void restore(file);
              }}
            />
          </div>
          <p className="mt-2.5 text-[12px] text-ink-3">Restoring replaces your current records with the contents of the file.</p>
        </div>
      </div>
    </Section>
  );
}

// ── Security ────────────────────────────────────────────────────────────────
function SecuritySection() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < 10) return setError("Use at least 10 characters for the new password.");
    if (next !== again) return setError("The new passwords do not match.");
    if (next === current) return setError("Choose a new password that is different from the current one.");
    setError(null);
    setBusy(true);
    try {
      await request("/api/auth/password", { method: "POST", body: { currentPassword: current, newPassword: next } });
      setCurrent("");
      setNext("");
      setAgain("");
      toast.success("Password changed", "Any other signed-in devices have been signed out.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await request("/api/auth/logout", { method: "POST" });
    } catch {
      /* the session cookie may already be gone */
    }
    window.location.href = "/login";
  }

  return (
    <Section id="security" icon={ShieldCheck} title="Security" subtitle="Your sign-in and how your data is protected on this server.">
      <div className="flex flex-col gap-5">
        <form onSubmit={changePassword} className="flex flex-col gap-4">
          <p className="text-[13px] font-medium text-ink">Change password</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Current password" htmlFor="pw-current">
              <Input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required maxLength={200} />
            </Field>
            <Field label="New password" htmlFor="pw-new" hint="At least 10 characters.">
              <Input id="pw-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required minLength={10} maxLength={200} />
            </Field>
            <Field label="Confirm new password" htmlFor="pw-again">
              <Input id="pw-again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required maxLength={200} />
            </Field>
          </div>
          {error && <p className="text-[13px] text-critical">{error}</p>}
          <div>
            <Button type="submit" variant="primary" loading={busy} disabled={!current || !next || !again}>
              Change password
            </Button>
          </div>
        </form>

        <Divider />

        <ul className="flex flex-col gap-1.5 text-[12.5px] leading-relaxed text-ink-2">
          <li className="flex gap-2">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            You stay signed in through an httpOnly session cookie that scripts in the browser cannot read. Changing your password signs out every other device.
          </li>
          <li className="flex gap-2">
            <KeyRound className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            Your password is stored only as a salted scrypt hash. The Anthropic API key and Google credentials are encrypted at rest (AES-256-GCM) and are never sent
            to the browser.
          </li>
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            Every record and receipt file is tied to your account and can only be read while signed in.
          </li>
        </ul>

        <div>
          <Button icon={<LogOut className="size-4" />} loading={signingOut} onClick={signOut}>
            Sign out
          </Button>
        </div>
      </div>
    </Section>
  );
}
