import type { SizeLabel } from "@/lib/models/types";

export function SizeSignalPill({
  size,
  abstained,
  candidate,
}: {
  size: SizeLabel | null;
  abstained?: boolean;
  candidate?: SizeLabel | null;
}) {
  if (abstained || !size) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-signal-abstain-soft px-2 py-0.5 text-xs font-medium text-signal-abstain">
        ABSTAIN
        {candidate ? <span className="opacity-70">({candidate})</span> : null}
      </span>
    );
  }
  if (size === "big") {
    return (
      <span className="inline-flex items-center rounded-md bg-signal-big-soft px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-signal-big">
        BIG
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-signal-small-soft px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-signal-small">
      SMALL
    </span>
  );
}

export function DigitBall({ digit, color }: { digit: number; color: string }) {
  const lower = color.toLowerCase();
  const hasViolet = lower.includes("violet");
  const bgClass = lower.includes("green")
    ? "bg-ball-green"
    : lower.includes("red")
      ? "bg-ball-red"
      : "bg-ball-violet";

  return (
    <span
      className={`tabular-nums-mono inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold text-primary-foreground ${bgClass} ${hasViolet ? "ring-2 ring-ball-violet ring-offset-1 ring-offset-card" : ""}`}
      title={`${digit} (${color})`}
    >
      {digit}
    </span>
  );
}

export function formatPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${(val * 100).toFixed(digits)}%`;
}

export function formatPeriodTail(period: string): string {
  if (period.length <= 8) return period;
  return `…${period.slice(-7)}`;
}