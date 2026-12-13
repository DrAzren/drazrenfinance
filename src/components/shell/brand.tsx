import { useId } from "react";
import { cn } from "@/lib/cn";

/** Monogram: an emerald shield-like tile with a gold growth stroke. */
export function BrandMark({ size = 36, className }: { size?: number; className?: string }) {
  // Unique gradient ids: the mark appears more than once per page, and a copy inside a hidden
  // container would otherwise blank out every other copy that shares its ids.
  const id = useId();
  const bg = `${id}-bg`;
  const gold = `${id}-gold`;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden>
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop stopColor="#0f8f66" />
          <stop offset="1" stopColor="#053d2d" />
        </linearGradient>
        <linearGradient id={gold} x1="8" y1="30" x2="32" y2="10" gradientUnits="userSpaceOnUse">
          <stop stopColor="#c9902a" />
          <stop offset="1" stopColor="#f3dc9c" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill={`url(#${bg})`} />
      <rect x="0.5" y="0.5" width="39" height="39" rx="11.5" stroke="rgba(255,255,255,0.18)" />
      <path d="M10 27.5 16.5 20l5 4.5L30 13" stroke={`url(#${gold})`} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M24.5 13H30v5.5" stroke={`url(#${gold})`} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLockup({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <BrandMark size={compact ? 32 : 38} />
      <div className="leading-none">
        <p className="text-[13px] font-semibold tracking-[0.2em] text-ink">DR AZREN</p>
        <p className="text-gradient-gold mt-1 text-[10.5px] font-semibold tracking-[0.42em]">FINANCE</p>
      </div>
    </div>
  );
}
