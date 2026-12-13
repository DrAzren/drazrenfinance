"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { errorMessage, request } from "@/lib/client/api";

export function AuthForm({ mode }: { mode: "login" | "setup" }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setup = mode === "setup";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (setup && password !== confirm) return setError("The two passwords do not match.");
    if (setup && password.length < 10) return setError("Use at least 10 characters for your password.");
    setBusy(true);
    try {
      await request(setup ? "/api/auth/setup" : "/api/auth/login", { body: setup ? { name, email, password } : { email, password } });
      window.location.href = "/";
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <motion.div
      className="w-full max-w-[420px]"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
    >
      <Card className="p-7 sm:p-8">
        <div className="mb-6">
          <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-emerald-soft text-emerald-bright">
            {setup ? <ShieldCheck className="size-5" /> : <LockKeyhole className="size-5" />}
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">{setup ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-2">
            {setup
              ? "This is a one-time setup. The account you create is the only one that can open this app."
              : "Sign in to your financial command center."}
          </p>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {setup && (
            <Field label="Your name" htmlFor="name">
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Dr Azren" required />
            </Field>
          )}
          <Field label="Email" htmlFor="email">
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              required
            />
          </Field>
          <Field label="Password" htmlFor="password" hint={setup ? "At least 10 characters. There is no password recovery — keep it somewhere safe." : undefined}>
            <div className="relative">
              <Input
                id="password"
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={setup ? "new-password" : "current-password"}
                className="pr-11"
                required
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
              >
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
          {setup && (
            <Field label="Confirm password" htmlFor="confirm">
              <Input
                id="confirm"
                type={show ? "text" : "password"}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
              />
            </Field>
          )}
          {error && (
            <p role="alert" className="rounded-xl border border-critical/25 bg-critical-soft px-3.5 py-2.5 text-[13px] text-critical">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-1 w-full">
            {setup ? "Create account" : "Sign in"}
          </Button>
        </form>
      </Card>
    </motion.div>
  );
}
