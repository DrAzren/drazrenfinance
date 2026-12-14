"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, motion, useReducedMotion } from "motion/react";
import { cn } from "./primitives";
import { formatRM } from "@/lib/finance/format";

/** Counts from the previous value to the new one. Respects reduced-motion. */
export function AnimatedNumber({
  value,
  format = (n: number) => Math.round(n).toLocaleString("en-MY"),
  duration = 0.9,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);

  useEffect(() => {
    if (reduce) {
      setDisplay(value);
      from.current = value;
      return;
    }
    const controls = animate(from.current, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplay(v),
    });
    from.current = value;
    return () => controls.stop();
  }, [value, duration, reduce]);

  return <span className={className}>{format(display)}</span>;
}

export function AnimatedMoney({ value, decimals = true, className }: { value: number; decimals?: boolean; className?: string }) {
  return <AnimatedNumber value={value} className={className} format={(n) => formatRM(n, { decimals })} />;
}

type BarTone = "emerald" | "gold" | "warning" | "critical" | "info" | "neutral";
const barColors: Record<BarTone, string> = {
  emerald: "var(--emerald)",
  gold: "var(--gold-deep)",
  warning: "var(--warning)",
  critical: "var(--critical)",
  info: "var(--info)",
  neutral: "var(--text-3)",
};

/** Animated horizontal progress bar. `value` is 0–100; values above 100 fill the bar. */
export function ProgressBar({
  value,
  tone = "emerald",
  height = 8,
  className,
  label,
  marker,
}: {
  value: number;
  tone?: BarTone;
  height?: number;
  className?: string;
  label?: string;
  /** Optional reference line position, 0–100 */
  marker?: number;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
      className={cn("relative w-full overflow-hidden rounded-full bg-glass-strong", className)}
      style={{ height }}
    >
      <motion.div
        className="h-full rounded-full"
        style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${barColors[tone]} 70%, transparent), ${barColors[tone]})` }}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      />
      {marker !== undefined && <div className="absolute top-0 h-full w-0.5 bg-ink/50" style={{ left: `${Math.max(0, Math.min(100, marker))}%` }} />}
    </div>
  );
}

/** Animated circular progress indicator with content in the centre. */
export function RingProgress({
  value,
  size = 160,
  stroke = 12,
  color = "var(--emerald)",
  trackColor = "var(--glass-strong)",
  children,
  className,
  label,
}: {
  /** 0–100 */
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  trackColor?: string;
  children?: ReactNode;
  className?: string;
  label?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cn("relative inline-flex items-center justify-center", className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${Math.round(pct)}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={trackColor} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (pct / 100) * c }}
          transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
          style={{ filter: `drop-shadow(0 0 10px color-mix(in srgb, ${color} 45%, transparent))` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/** Fades and lifts content in; use `delay` to stagger siblings. */
export function FadeIn({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** Premium loading mark: a gold arc orbiting an emerald core. */
export function BrandLoader({ label = "Loading your finances" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-5" role="status" aria-live="polite">
      <div className="relative size-16">
        <div className="absolute inset-0 rounded-full border border-line" />
        <div
          className="absolute inset-0 rounded-full border-2 border-transparent border-t-gold border-r-gold/40"
          style={{ animation: "orbit 1.1s linear infinite" }}
        />
        <motion.div
          className="absolute inset-[18px] rounded-full bg-emerald"
          animate={{ scale: [0.85, 1, 0.85], opacity: [0.7, 1, 0.7] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          style={{ boxShadow: "0 0 28px var(--emerald)" }}
        />
      </div>
      <p className="text-[13px] tracking-wide text-ink-2">{label}</p>
    </div>
  );
}
