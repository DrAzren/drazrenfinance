"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  BarChart3,
  CalendarCheck,
  Check,
  Copy,
  FileText,
  History,
  KeyRound,
  LifeBuoy,
  LineChart,
  MessageSquarePlus,
  PiggyBank,
  Repeat,
  Scale,
  ShoppingBag,
  Sparkles,
  Square,
  Trash2,
  TrendingDown,
  User,
  Wallet,
} from "lucide-react";
import type { AiConversation, AiInsight, AiMessage } from "@/db/schema";
import { errorMessage, request, useAppData } from "@/lib/client/api";
import { streamRequest } from "@/lib/client/stream";
import { BrandMark } from "@/components/shell/brand";
import { FadeIn } from "@/components/ui/motion";
import { Markdown } from "@/components/ui/markdown";
import { Badge, Button, Card, CardHeader, Field, IconButton, Input, MoneyInput, Notice, PageHeader, Segmented, Select, cn } from "@/components/ui/primitives";
import { useConfirm, useToast } from "@/components/ui/overlay";
import { ADVICE_DISCLAIMER } from "@/lib/constants";
import { INSIGHT_TYPES, type InsightType } from "@/lib/finance/ai-context";
import { addMonthsYM, formatDate, monthLabel, ymOf } from "@/lib/finance/dates";
import { formatPct, formatRM } from "@/lib/finance/format";
import { analyseSubscriptions } from "@/lib/finance/insights";
import { overview, trailingAverages } from "@/lib/finance/summary";

type ChatMessage = { id: string; role: "user" | "assistant"; content: string; pending?: boolean };

const SUGGESTIONS: { text: string; icon: typeof Wallet }[] = [
  { text: "Where is most of my money going?", icon: BarChart3 },
  { text: "How much disposable income do I have after all commitments?", icon: Wallet },
  { text: "Am I spending too much on subscriptions?", icon: Repeat },
  { text: "Can I afford a new laptop worth RM8,000?", icon: ShoppingBag },
  { text: "How can I save an additional RM1,000 every month?", icon: PiggyBank },
  { text: "Analyse my financial performance for the last three months.", icon: LineChart },
  { text: "Berapa baki duit saya selepas tolak semua komitmen?", icon: Wallet },
  { text: "Kalau saya nak menyimpan RM2,000 sebulan, apa yang perlu saya kurangkan?", icon: TrendingDown },
  { text: "Apakah komitmen tahunan saya yang akan datang?", icon: CalendarCheck },
];

const insightIcons: Record<InsightType, typeof Wallet> = {
  monthly_review: CalendarCheck,
  savings_plan: PiggyBank,
  emergency_fund: LifeBuoy,
  debt_strategy: Scale,
  spending_optimization: TrendingDown,
  annual_projection: LineChart,
  affordability: ShoppingBag,
  budget_recommendations: BarChart3,
  subscription_review: Repeat,
};

function AdvisorInner() {
  const params = useSearchParams();
  const app = useAppData().data!;
  const configured = app.integrations.ai.configured;
  const initialTab = params.get("insight") || params.get("review") ? "plans" : "chat";
  const [tab, setTab] = useState<"chat" | "plans">(initialTab);

  return (
    <div>
      <PageHeader
        title="AI Advisor"
        description="Ask anything about your finances in English or Bahasa Melayu. Answers are built from the figures recorded in this app."
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "chat", label: "Chat" },
              { value: "plans", label: "Reviews & plans" },
            ]}
            label="Advisor mode"
          />
        }
      />

      {!configured && <SetupNotice />}
      {app.hasDemoData && configured && (
        <Notice tone="warning" className="mb-4" title="Demo data is loaded">
          The advisor analyses whatever is recorded — at the moment that includes sample data.
        </Notice>
      )}

      <div className={tab === "chat" ? "block" : "hidden"}>
        <Chat configured={configured} initialQuestion={params.get("q")} />
      </div>
      <div className={tab === "plans" ? "block" : "hidden"}>
        <Plans configured={configured} initialType={params.get("review") ? "monthly_review" : (params.get("insight") as InsightType | null)} initialPeriod={params.get("review")} />
      </div>

      <p className="mt-5 text-center text-[11.5px] leading-relaxed text-ink-3">{ADVICE_DISCLAIMER}</p>
    </div>
  );
}

/** Shown when no API key is configured: how to enable AI, plus figures the app can calculate on its own. */
function SetupNotice() {
  const { data, today } = useAppData().data!;
  const ym = ymOf(today);
  const o = overview(data, ym, today);
  const avg = trailingAverages(data, addMonthsYM(ym, -1), 3);
  const findings = analyseSubscriptions(data.subscriptions, avg.income || o.month.income);
  const disposable = (avg.income || o.month.income) - o.commitments.monthlyEquivalent - o.subscriptions.monthly;
  return (
    <div className="mb-4 flex flex-col gap-4">
      <Notice
        tone="gold"
        icon={<KeyRound className="size-[18px]" />}
        title="The AI advisor is not connected yet"
        action={
          <Link href="/settings#ai">
            <Button variant="gold" size="sm">
              Add API key in Settings
            </Button>
          </Link>
        }
      >
        Add an Anthropic API key to enable the conversational advisor, monthly reviews, plans and receipt scanning. Until then nothing is sent anywhere, and no AI answers are
        simulated — the figures below are calculated directly from your records.
      </Notice>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="!p-4">
          <p className="text-[12px] text-ink-2">Income after commitments and subscriptions</p>
          <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">{formatRM(disposable, { decimals: false })}</p>
          <p className="mt-0.5 text-[11.5px] text-ink-3">
            {avg.months ? `Average income over ${avg.months} month${avg.months === 1 ? "" : "s"}` : "This month's income"} − {formatRM(o.commitments.monthlyEquivalent + o.subscriptions.monthly, { decimals: false })} a month
          </p>
        </Card>
        <Card className="!p-4">
          <p className="text-[12px] text-ink-2">{o.incomePending ? "Typical savings rate" : "Savings rate this month"}</p>
          <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">{formatPct(o.incomePending ? o.typicalSavingsRate : o.month.savingsRate, 1)}</p>
          <p className="mt-0.5 text-[11.5px] text-ink-3">
            {o.incomePending
              ? `Average of the last ${o.typicalIncomeMonths} complete month${o.typicalIncomeMonths === 1 ? "" : "s"} — this month is still in progress`
              : `Net ${formatRM(o.month.net, { decimals: false })} of ${formatRM(o.month.income, { decimals: false })} income`}
          </p>
        </Card>
        <Card className="!p-4">
          <p className="text-[12px] text-ink-2">Subscription findings</p>
          <p className="mt-1 text-[20px] font-semibold tracking-tight text-ink">{findings.length}</p>
          <p className="mt-0.5 text-[11.5px] text-ink-3">
            <Link href="/subscriptions" className="text-emerald-bright hover:underline">
              Open the subscription review
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}

// ── Chat ────────────────────────────────────────────────────────────────────
function Chat({ configured, initialQuestion }: { configured: boolean; initialQuestion: string | null }) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const conversations = useQuery({ queryKey: ["ai-conversations"], queryFn: () => request<AiConversation[]>("/api/ai/conversations"), enabled: configured });
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState(initialQuestion ?? "");
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const autoSent = useRef(false);

  const scrollDown = useCallback(() => {
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }));
  }, []);

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || busy || !configured) return;
      setBusy(true);
      setInput("");
      const stamp = Date.now();
      const pendingId = `pending-${stamp}`;
      const questionId = `u-${stamp}`;
      setMessages((list) => [...list, { id: questionId, role: "user", content: question }, { id: pendingId, role: "assistant", content: "", pending: true }]);
      scrollDown();
      const controller = new AbortController();
      abort.current = controller;
      try {
        const done = await streamRequest(
          "/api/ai/chat",
          { conversationId, message: question },
          {
            signal: controller.signal,
            onStart: (e) => typeof e.conversationId === "string" && setConversationId(e.conversationId),
            onDelta: (delta) => {
              setMessages((list) => list.map((m) => (m.id === pendingId ? { ...m, content: m.content + delta } : m)));
              const el = scroller.current;
              if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) scrollDown();
            },
          },
        );
        setMessages((list) => list.map((m) => (m.id === pendingId ? { ...m, id: String(done.messageId ?? pendingId), pending: false } : m)));
        if (done.truncated) toast.warning("The answer was cut short", "Ask the advisor to continue if you need the rest.");
        qc.invalidateQueries({ queryKey: ["ai-conversations"] });
      } catch (err) {
        // The server does not keep an unanswered question, so mirror that here and hand the text back.
        setMessages((list) => list.filter((m) => m.id !== pendingId && m.id !== questionId));
        setInput(question);
        if ((err as Error)?.name !== "AbortError") toast.error("The advisor could not answer", errorMessage(err));
        qc.invalidateQueries({ queryKey: ["ai-conversations"] });
      } finally {
        abort.current = null;
        setBusy(false);
        textarea.current?.focus();
      }
    },
    [busy, configured, conversationId, qc, scrollDown, toast],
  );

  // A question passed in the URL (from the dashboard, for example) is asked straight away.
  useEffect(() => {
    if (initialQuestion && configured && !autoSent.current) {
      autoSent.current = true;
      void send(initialQuestion);
    }
  }, [initialQuestion, configured, send]);

  async function openConversation(id: string) {
    if (busy) return;
    setLoadingHistory(true);
    setShowHistory(false);
    try {
      const res = await request<{ messages: AiMessage[] }>(`/api/ai/conversations/${id}`);
      setConversationId(id);
      setMessages(res.messages.map((m) => ({ id: m.id, role: m.role as "user" | "assistant", content: m.content })));
      scrollDown();
    } catch (err) {
      toast.error("Could not open the conversation", errorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  }

  function newChat() {
    if (busy) return;
    setConversationId(null);
    setMessages([]);
    setShowHistory(false);
    textarea.current?.focus();
  }

  async function deleteConversation(c: AiConversation) {
    const ok = await confirm({ title: "Delete this conversation?", body: `"${c.title}" will be removed permanently.`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await request(`/api/ai/conversations/${c.id}`, { method: "DELETE" });
      if (c.id === conversationId) newChat();
      qc.invalidateQueries({ queryKey: ["ai-conversations"] });
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    }
  }

  const list = conversations.data ?? [];
  const historyPanel = (
    <div className="flex h-full flex-col">
      <Button variant="secondary" icon={<MessageSquarePlus className="size-4" />} onClick={newChat} className="w-full">
        New conversation
      </Button>
      <p className="mb-1.5 mt-4 px-1 text-[11px] font-medium uppercase tracking-wide text-ink-3">Recent</p>
      <ul className="scroll-thin -mr-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1">
        {list.length === 0 && <li className="px-1 py-2 text-[12.5px] text-ink-3">{configured ? "No conversations yet" : "Conversations appear here once AI is connected"}</li>}
        {list.map((c) => (
          <li key={c.id} className="group flex items-center gap-1">
            <button
              type="button"
              onClick={() => openConversation(c.id)}
              className={cn("min-w-0 flex-1 rounded-xl px-2.5 py-2 text-left transition-colors", c.id === conversationId ? "bg-glass-strong" : "hover:bg-glass")}
            >
              <span className="block truncate text-[13px] text-ink">{c.title}</span>
              <span className="block text-[11px] text-ink-3">{formatDate(c.updatedAt.slice(0, 10), { year: true })}</span>
            </button>
            <IconButton size="sm" label="Delete conversation" className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100" onClick={() => deleteConversation(c)}>
              <Trash2 className="size-3.5" />
            </IconButton>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card className="hidden h-[calc(100dvh-250px)] min-h-[480px] lg:block">{historyPanel}</Card>

      <Card padded={false} className="flex h-[calc(100dvh-250px)] min-h-[480px] flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5 lg:hidden">
          <Button size="sm" variant="ghost" icon={<History className="size-4" />} onClick={() => setShowHistory((s) => !s)}>
            Conversations
          </Button>
          <Button size="sm" variant="ghost" icon={<MessageSquarePlus className="size-4" />} onClick={newChat}>
            New
          </Button>
        </div>
        <AnimatePresence initial={false}>
          {showHistory && (
            <motion.div initial={{ height: 0 }} animate={{ height: 260 }} exit={{ height: 0 }} className="overflow-hidden border-b border-line lg:hidden">
              <div className="h-[260px] p-4">{historyPanel}</div>
            </motion.div>
          )}
        </AnimatePresence>

        <div ref={scroller} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {loadingHistory ? (
            <p className="py-10 text-center text-[13px] text-ink-3">Loading conversation…</p>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-6 text-center">
              <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5 }} className="mb-4">
                <BrandMark size={52} />
              </motion.div>
              <h2 className="text-[20px] font-semibold tracking-tight text-ink">What would you like to know?</h2>
              <p className="mt-1.5 max-w-md text-[13.5px] leading-relaxed text-ink-2">
                I work from your recorded income, spending, commitments, subscriptions, savings and tax records — and I will say so when something has not been recorded.
              </p>
              <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s, i) => (
                  <motion.button
                    key={s.text}
                    type="button"
                    disabled={!configured || busy}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.03 * i }}
                    onClick={() => send(s.text)}
                    className="flex items-start gap-2.5 rounded-2xl border border-line bg-glass px-3.5 py-3 text-left text-[13px] leading-snug text-ink transition-colors hover:border-emerald/40 hover:bg-glass-strong disabled:opacity-50"
                  >
                    <s.icon className="mt-0.5 size-4 shrink-0 text-emerald-bright" />
                    {s.text}
                  </motion.button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="mx-auto flex max-w-3xl flex-col gap-5">
              {messages.map((m) => (
                <li key={m.id} className={cn("flex gap-3", m.role === "user" && "flex-row-reverse")}>
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", m.role === "user" ? "bg-glass-strong text-ink-2" : "bg-emerald-soft text-emerald-bright")}>
                    {m.role === "user" ? <User className="size-4" /> : <Sparkles className="size-4" />}
                  </span>
                  {m.role === "user" ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-emerald-soft px-4 py-2.5 text-[14px] leading-relaxed text-ink">{m.content}</div>
                  ) : (
                    <div className="min-w-0 max-w-full flex-1 pt-1">
                      {m.content ? (
                        <Markdown>{m.content}</Markdown>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 py-1.5 text-[13px] text-ink-3" role="status">
                          <span className="flex gap-1">
                            {[0, 1, 2].map((i) => (
                              <motion.span key={i} className="size-1.5 rounded-full bg-emerald" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.18 }} />
                            ))}
                          </span>
                          Reviewing your figures
                        </span>
                      )}
                      {!m.pending && m.content && <CopyButton text={m.content} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <form
          className="border-t border-line p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-line bg-glass p-2 focus-within:border-emerald focus-within:ring-2 focus-within:ring-emerald/20">
            <textarea
              ref={textarea}
              rows={1}
              value={input}
              disabled={!configured}
              maxLength={6000}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder={configured ? "Ask about your money — English atau Bahasa Melayu" : "Connect the AI advisor in Settings to start asking"}
              aria-label="Your question"
              className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2.5 py-2 text-[14px] leading-relaxed text-ink placeholder:text-ink-3 focus:outline-none disabled:opacity-60"
            />
            {busy ? (
              <Button type="button" variant="secondary" className="size-10 shrink-0 !px-0" aria-label="Stop" onClick={() => abort.current?.abort()}>
                <Square className="size-4" />
              </Button>
            ) : (
              <Button type="submit" variant="primary" className="size-10 shrink-0 !px-0" aria-label="Send" disabled={!configured || !input.trim()}>
                <ArrowUp className="size-[18px]" />
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        });
      }}
      className="mt-2 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11.5px] text-ink-3 transition-colors hover:bg-glass-strong hover:text-ink"
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

// ── Reviews & plans ─────────────────────────────────────────────────────────
function Plans({ configured, initialType, initialPeriod }: { configured: boolean; initialType: InsightType | null; initialPeriod: string | null }) {
  const { today } = useAppData().data!;
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const ym = ymOf(today);
  const valid = initialType && INSIGHT_TYPES.some((t) => t.type === initialType) ? initialType : null;
  const insights = useQuery({ queryKey: ["ai-insights"], queryFn: () => request<AiInsight[]>("/api/ai/insights") });
  const [type, setType] = useState<InsightType>(valid ?? "monthly_review");
  const [period, setPeriod] = useState(initialPeriod && /^\d{4}-\d{2}$/.test(initialPeriod) && initialPeriod <= ym ? initialPeriod : addMonthsYM(ym, -1));
  const [item, setItem] = useState("");
  const [price, setPrice] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ title: string; content: string } | null>(null);
  const [viewing, setViewing] = useState<AiInsight | null>(null);
  const abort = useRef<AbortController | null>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const autoRan = useRef(false);

  const months = useMemo(() => Array.from({ length: 18 }, (_, i) => addMonthsYM(ym, -i)), [ym]);
  const meta = INSIGHT_TYPES.find((t) => t.type === type)!;

  const generate = useCallback(
    async (t: InsightType, opts: { period?: string } = {}) => {
      if (busy || !configured) return;
      const body: Record<string, unknown> = { type: t };
      if (t === "monthly_review") body.period = opts.period ?? period;
      if (t === "affordability") {
        const p = Number(price);
        if (!item.trim() || !Number.isFinite(p) || p <= 0) {
          toast.warning("Tell the advisor what you want to buy", "Enter the item and its price first.");
          return;
        }
        body.item = item.trim();
        body.price = p;
      }
      if (t === "savings_plan" && Number(target) > 0) body.target = Number(target);
      setBusy(true);
      setViewing(null);
      setDraft({ title: INSIGHT_TYPES.find((x) => x.type === t)!.title, content: "" });
      requestAnimationFrame(() => viewer.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      const controller = new AbortController();
      abort.current = controller;
      try {
        const done = await streamRequest("/api/ai/insights", body, {
          signal: controller.signal,
          onDelta: (delta) => setDraft((d) => (d ? { ...d, content: d.content + delta } : d)),
        });
        const saved = done.insight as AiInsight;
        setDraft(null);
        setViewing(saved);
        qc.setQueryData<AiInsight[]>(["ai-insights"], (old) => [saved, ...(old ?? [])]);
        if (done.truncated) toast.warning("The report was cut short", "It reached the length limit before finishing.");
      } catch (err) {
        setDraft(null);
        if ((err as Error)?.name !== "AbortError") toast.error("Could not generate the report", errorMessage(err));
      } finally {
        abort.current = null;
        setBusy(false);
      }
    },
    [busy, configured, item, period, price, qc, target, toast],
  );

  // Arriving from a notification or an "Ask AI" link: show the existing review, or produce it.
  useEffect(() => {
    if (!valid || autoRan.current || !insights.isSuccess) return;
    autoRan.current = true;
    if (valid === "affordability") return;
    if (valid === "monthly_review") {
      const existing = insights.data.find((i) => i.type === "monthly_review" && i.period === period);
      if (existing) {
        setViewing(existing);
        return;
      }
    }
    if (configured) void generate(valid, { period });
  }, [valid, insights.isSuccess, insights.data, configured, generate, period]);

  async function remove(insight: AiInsight) {
    const ok = await confirm({ title: "Delete this report?", body: `"${insight.title}" will be removed permanently.`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await request(`/api/ai/insights/${insight.id}`, { method: "DELETE" });
      qc.setQueryData<AiInsight[]>(["ai-insights"], (old) => (old ?? []).filter((i) => i.id !== insight.id));
      if (viewing?.id === insight.id) setViewing(null);
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    }
  }

  const saved = insights.data ?? [];
  const shown = draft ?? (viewing ? { title: viewing.title, content: viewing.content } : null);

  return (
    <div className="grid gap-4 xl:grid-cols-12">
      <div className="flex flex-col gap-4 xl:col-span-5">
        <Card>
          <CardHeader title="Generate a review or plan" subtitle="Each report is written from your recorded data and saved below." />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {INSIGHT_TYPES.map((t) => {
              const Icon = insightIcons[t.type];
              return (
                <button
                  key={t.type}
                  type="button"
                  onClick={() => setType(t.type)}
                  aria-pressed={type === t.type}
                  className={cn(
                    "flex items-start gap-3 rounded-2xl border p-3 text-left transition-colors",
                    type === t.type ? "border-emerald/50 bg-emerald-soft" : "border-line bg-glass hover:border-line-strong",
                  )}
                >
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl", type === t.type ? "bg-emerald text-on-accent" : "bg-glass-strong text-ink-2")}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-ink">{t.title}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-3">{t.description}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
            {type === "monthly_review" && (
              <Field label="Month to review" htmlFor="ins-month" hint={period === ym ? "This month is still in progress, so the review will be partial." : undefined}>
                <Select id="ins-month" value={period} onChange={(e) => setPeriod(e.target.value)}>
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m, true)}
                      {m === ym ? " (in progress)" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {type === "affordability" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="What do you want to buy?" htmlFor="ins-item">
                  <Input id="ins-item" value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. New laptop" maxLength={120} />
                </Field>
                <Field label="Price" htmlFor="ins-price">
                  <MoneyInput id="ins-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="8000.00" />
                </Field>
              </div>
            )}
            {type === "savings_plan" && (
              <Field label="Monthly savings target" optional htmlFor="ins-target" hint="Leave empty and the advisor will recommend a realistic amount.">
                <MoneyInput id="ins-target" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="2000.00" />
              </Field>
            )}
            {busy ? (
              <Button variant="secondary" icon={<Square className="size-4" />} onClick={() => abort.current?.abort()}>
                Stop
              </Button>
            ) : (
              <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!configured} onClick={() => generate(type)}>
                Generate {meta.title.toLowerCase()}
              </Button>
            )}
            {!configured && <p className="text-[12px] text-ink-3">Add an API key in Settings to generate reports.</p>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Saved reports" subtitle={saved.length ? `${saved.length} stored` : "Generated reviews and plans are kept here"} />
          {saved.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-ink-3">Nothing generated yet.</p>
          ) : (
            <ul className="scroll-thin -mr-2 flex max-h-[360px] flex-col gap-0.5 overflow-y-auto pr-2">
              {saved.map((i) => {
                const Icon = insightIcons[i.type as InsightType] ?? FileText;
                return (
                  <li key={i.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setViewing(i);
                        requestAnimationFrame(() => viewer.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
                      }}
                      className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors", viewing?.id === i.id ? "bg-glass-strong" : "hover:bg-glass")}
                    >
                      <Icon className="size-4 shrink-0 text-ink-3" />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] text-ink">{i.title}</span>
                        <span className="block text-[11px] text-ink-3">{formatDate(i.createdAt.slice(0, 10), { year: true })}</span>
                      </span>
                    </button>
                    <IconButton size="sm" label="Delete report" onClick={() => remove(i)}>
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <div ref={viewer} className="scroll-mt-24 xl:col-span-7">
        <Card className="min-h-[420px]">
          {shown ? (
            <FadeIn key={viewing?.id ?? "draft"}>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                <div className="min-w-0">
                  <h2 className="text-[17px] font-semibold tracking-tight text-ink">{shown.title}</h2>
                  <p className="mt-0.5 text-[12px] text-ink-3">
                    {draft ? "Writing…" : viewing ? `Generated ${formatDate(viewing.createdAt.slice(0, 10), { year: true })} from your recorded data` : ""}
                  </p>
                </div>
                {viewing && !draft && (
                  <div className="no-print flex items-center gap-1.5">
                    <Badge tone="gold" icon={<Sparkles className="size-3" />}>
                      AI-written
                    </Badge>
                    <Button size="sm" variant="ghost" icon={<FileText className="size-3.5" />} onClick={() => window.print()}>
                      Print
                    </Button>
                  </div>
                )}
              </div>
              {shown.content ? <Markdown>{shown.content}</Markdown> : <p className="py-10 text-center text-[13px] text-ink-3">Reviewing your figures…</p>}
              {viewing && !draft && <CopyButton text={viewing.content} />}
            </FadeIn>
          ) : (
            <div className="flex h-full min-h-[380px] flex-col items-center justify-center px-6 text-center">
              <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-gold-soft text-gold">
                <FileText className="size-6" />
              </span>
              <p className="text-[15px] font-semibold text-ink">Your report appears here</p>
              <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-ink-2">
                Choose a review or plan and generate it. Figures taken from your records are stated as recorded; anything projected is marked as an estimate.
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function AdvisorPage() {
  return (
    <Suspense>
      <AdvisorInner />
    </Suspense>
  );
}
