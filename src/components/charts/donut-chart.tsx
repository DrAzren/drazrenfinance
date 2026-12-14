"use client";

import { usePrinting } from "./use-printing";
import { useState, type ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { motion } from "motion/react";
import { formatPct, formatRM } from "@/lib/finance/format";
import { SERIES_COLORS, SERIES_OTHER } from "@/lib/client/categories";
import { cn } from "@/components/ui/primitives";

export type DonutSlice = { label: string; value: number; share: number; color?: string; hint?: string };

/** Colour by position in a ranked list; an "Other" bucket always takes the neutral colour. */
export function sliceColor(label: string, index: number): string {
  return label === "Other" ? SERIES_OTHER : (SERIES_COLORS[index] ?? SERIES_OTHER);
}

/**
 * Interactive donut with a ranked legend. Hovering or focusing a legend row highlights its
 * segment and shows its figures in the centre. Values stay in text colours; the swatch carries identity.
 */
export function DonutChart({
  slices,
  totalLabel = "Total",
  size = 208,
  onSelect,
  selected,
  className,
  empty,
}: {
  slices: DonutSlice[];
  totalLabel?: string;
  size?: number;
  onSelect?: (label: string) => void;
  selected?: string | null;
  className?: string;
  empty?: ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const animate = !usePrinting();
  const total = slices.reduce((t, s) => t + s.value, 0);
  const coloured = slices.map((s, i) => ({ ...s, color: s.color ?? sliceColor(s.label, i) }));
  const selectedIndex = selected ? coloured.findIndex((s) => s.label === selected) : -1;
  const active = hover ?? (selectedIndex >= 0 ? selectedIndex : null);
  const focus = active !== null ? coloured[active] : null;

  if (!slices.length || total <= 0) {
    return <div className={cn("flex min-h-[200px] items-center justify-center text-center text-[13px] text-ink-3", className)}>{empty ?? "Nothing to show yet"}</div>;
  }

  return (
    <div className={cn("@container", className)}>
    <div className="flex flex-col items-center gap-6 @md:flex-row">
      <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Breakdown: ${coloured.map((s) => `${s.label} ${formatPct(s.share)}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={coloured}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={coloured.length > 1 ? 2 : 0}
              startAngle={90}
              endAngle={-270}
              stroke="none"
              cornerRadius={4}
              isAnimationActive={animate}
              animationDuration={900}
              onMouseEnter={(_, i) => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={(_, i) => onSelect?.(coloured[i].label)}
            >
              {coloured.map((s, i) => (
                <Cell key={s.label} fill={s.color} opacity={active === null || active === i ? 1 : 0.35} style={{ cursor: onSelect ? "pointer" : "default", transition: "opacity 150ms" }} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <motion.div key={focus?.label ?? "total"} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
            <p className="max-w-[120px] truncate text-[11.5px] text-ink-3">{focus ? focus.label : totalLabel}</p>
            <p className="mt-0.5 text-[19px] font-semibold tracking-tight text-ink">{formatRM(focus ? focus.value : total, { decimals: false })}</p>
            {focus && <p className="text-[11.5px] text-ink-2">{formatPct(focus.share, 1)}</p>}
          </motion.div>
        </div>
      </div>

      <ul className="flex w-full min-w-0 flex-1 flex-col gap-0.5">
        {coloured.map((s, i) => {
          const Row = onSelect ? "button" : "div";
          return (
            <li key={s.label}>
              <Row
                {...(onSelect ? { type: "button" as const, onClick: () => onSelect(s.label) } : {})}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors",
                  active === i ? "bg-glass-strong" : "hover:bg-glass",
                  selected === s.label && "ring-1 ring-emerald/40",
                )}
              >
                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-ink">{s.label}</span>
                  {s.hint && <span className="block truncate text-[11.5px] text-ink-3">{s.hint}</span>}
                </span>
                <span className="tnum shrink-0 text-[13px] font-medium text-ink">{formatRM(s.value, { decimals: false })}</span>
                <span className="tnum w-11 shrink-0 text-right text-[12px] text-ink-3">{formatPct(s.share)}</span>
              </Row>
            </li>
          );
        })}
      </ul>
    </div>
    </div>
  );
}
