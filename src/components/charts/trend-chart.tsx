"use client";

import { useMemo, useState } from "react";
import { usePrinting } from "./use-printing";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import { formatRM, formatRMCompact } from "@/lib/finance/format";
import { cn } from "@/components/ui/primitives";

export type TrendSeries = {
  key: string;
  label: string;
  color: string;
  type: "bar" | "line" | "area";
  /** Bars and areas sharing a stackId are stacked */
  stackId?: string;
  dashed?: boolean;
};

export type TrendDatum = { label: string; [key: string]: string | number | null };

type ValueFormat = "money" | "percent" | "score";

const formatters: Record<ValueFormat, { axis: (n: number) => string; full: (n: number) => string }> = {
  // Non-breaking space so the axis never wraps "RM" onto its own line.
  money: { axis: (n) => formatRMCompact(n).replace(/ /g, "\u00a0"), full: (n) => formatRM(n) },
  percent: { axis: (n) => `${Math.round(n)}%`, full: (n) => `${n.toFixed(1)}%` },
  score: { axis: (n) => String(Math.round(n)), full: (n) => `${Math.round(n)} / 100` },
};

type TipEntry = { dataKey?: unknown; value?: unknown };

function ChartTooltip({
  active,
  payload,
  label,
  series,
  format,
}: {
  active?: boolean;
  payload?: readonly TipEntry[];
  label?: unknown;
  series: TrendSeries[];
  format: ValueFormat;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[168px] rounded-xl border border-line-strong bg-surface-2 px-3 py-2.5 shadow-xl">
      <p className="mb-1.5 text-[12px] font-semibold text-ink">{String(label ?? "")}</p>
      <div className="flex flex-col gap-1">
        {series.map((s) => {
          const entry = payload.find((p) => p.dataKey === s.key);
          if (!entry || entry.value === null || entry.value === undefined) return null;
          return (
            <div key={s.key} className="flex items-center justify-between gap-4 text-[12px]">
              <span className="flex items-center gap-1.5 text-ink-2">
                <span className={cn("inline-block w-2.5 rounded-sm", s.type === "line" ? "h-0.5" : "h-2.5")} style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="tnum font-medium text-ink">{formatters[format].full(Number(entry.value))}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Time-series chart on a single value axis. Bars, lines and areas may be combined as long as
 * they share the unit. Includes a legend, hover tooltip and a table view of the same data.
 */
export function TrendChart({
  data: dataProp,
  series: seriesProp,
  format = "money",
  height = 280,
  domain,
  zeroLine,
  className,
  emptyLabel = "No data for this period yet",
}: {
  data: TrendDatum[];
  series: TrendSeries[];
  format?: ValueFormat;
  height?: number;
  domain?: [number, number];
  zeroLine?: boolean;
  className?: string;
  emptyLabel?: string;
}) {
  const [table, setTable] = useState(false);
  const animate = !usePrinting();
  const fmt = formatters[format];
  // Callers usually build these arrays inline. Keep their identity stable while the content is unchanged,
  // otherwise every parent re-render restarts the chart's entry animation and the marks never finish drawing.
  const dataKey = JSON.stringify(dataProp);
  const seriesKey = JSON.stringify(seriesProp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => dataProp, [dataKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const series = useMemo(() => seriesProp, [seriesKey]);
  // Bars and areas encode value by length/extent, so their axis must include zero.
  const needsZero = series.some((s) => s.type !== "line");
  const values = data.flatMap((d) => series.map((s) => d[s.key]).filter((v): v is number => typeof v === "number"));
  const hasNegative = values.some((v) => v < 0);
  const hasPositive = values.some((v) => v > 0);
  const autoDomain: [number | "auto", number | "auto"] = !needsZero ? ["auto", "auto"] : !hasNegative ? [0, "auto"] : !hasPositive ? ["auto", 0] : ["auto", "auto"];
  const hasData = data.some((d) => series.some((s) => typeof d[s.key] === "number" && d[s.key] !== 0));

  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="Legend">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 text-[12px] text-ink-2">
              <span
                className={cn("inline-block w-3 rounded-sm", s.type === "line" ? "h-0.5" : "h-3")}
                style={{ background: s.color, opacity: s.type === "area" ? 0.75 : 1 }}
              />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setTable((t) => !t)}
          className="no-print inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] text-ink-3 transition-colors hover:bg-glass-strong hover:text-ink"
          aria-pressed={table}
        >
          {table ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}
          {table ? "Chart" : "Table"}
        </button>
      </div>

      {table ? (
        <div className="scroll-thin overflow-x-auto" style={{ maxHeight: height }}>
          <table className="w-full min-w-[420px] text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-left text-ink-3">
                <th className="py-2 pr-3 font-medium">Period</th>
                {series.map((s) => (
                  <th key={s.key} className="py-2 pl-3 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-3 text-ink-2">{d.label}</td>
                  {series.map((s) => (
                    <td key={s.key} className="tnum py-2 pl-3 text-right text-ink">
                      {typeof d[s.key] === "number" ? fmt.full(d[s.key] as number) : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !hasData ? (
        <div className="flex items-center justify-center rounded-2xl border border-dashed border-line text-[13px] text-ink-3" style={{ height }}>
          {emptyLabel}
        </div>
      ) : (
        <div style={{ height }} role="img" aria-label={`Chart of ${series.map((s) => s.label).join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="22%" barGap={2}>
              <defs>
                {series
                  .filter((s) => s.type === "area")
                  .map((s) => (
                    <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={s.color} stopOpacity={0.03} />
                    </linearGradient>
                  ))}
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--axis)" }} tickMargin={8} minTickGap={12} />
              <YAxis tickLine={false} axisLine={false} width={60} tickFormatter={fmt.axis} domain={domain ?? autoDomain} />
              <Tooltip
                cursor={{ fill: "var(--glass-strong)", stroke: "var(--axis)" }}
                content={(props) => <ChartTooltip {...(props as object)} series={series} format={format} />}
              />
              {zeroLine && <ReferenceLine y={0} stroke="var(--axis)" />}
              {series.map((s) =>
                s.type === "bar" ? (
                  <Bar key={s.key} isAnimationActive={animate} dataKey={s.key} name={s.label} fill={s.color} stackId={s.stackId} radius={s.stackId ? 0 : [4, 4, 0, 0]} maxBarSize={34} stroke="var(--surface)" strokeWidth={s.stackId ? 1 : 0} />
                ) : s.type === "area" ? (
                  <Area key={s.key} isAnimationActive={animate} dataKey={s.key} name={s.label} type="monotone" stackId={s.stackId} stroke={s.color} strokeWidth={2} fill={`url(#grad-${s.key})`} dot={false} activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }} connectNulls />
                ) : (
                  <Line key={s.key} isAnimationActive={animate} dataKey={s.key} name={s.label} type="monotone" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined} dot={data.length <= 12 ? { r: 3, fill: s.color, stroke: "var(--surface)", strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} connectNulls />
                ),
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
