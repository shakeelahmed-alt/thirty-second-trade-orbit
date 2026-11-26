import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, Target } from "lucide-react";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import { nextPeriodNumber } from "@/lib/models/engine";
import type { PredictionEvidence } from "@/lib/research/metrics";
import { deriveNextPaperConsensus } from "./model-status-data";

interface DrawSummary {
  period_number: string;
  result_number: number;
  color: string;
  size: string;
  drawn_at: string | null;
}

function digitColorClass(color: string): string {
  const c = color.toLowerCase();
  if (c.includes("green")) return "bg-ball-green text-primary-foreground";
  if (c.includes("red")) return "bg-ball-red text-primary-foreground";
  return "bg-ball-violet text-primary-foreground";
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `00:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function LiveGameRow({
  draws,
  predictions,
}: {
  draws: DrawSummary[];
  predictions: PredictionEvidence[];
}) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const latestDraw = draws[0] ?? null;
  const currentPeriod = latestDraw ? nextPeriodNumber(latestDraw.period_number) : null;
  const parsedCurrent = currentPeriod ? parseWinGoPeriod(currentPeriod) : null;
  const msRemaining =
    nowMs !== null
      ? parsedCurrent && parsedCurrent.endTimeMs > nowMs
        ? parsedCurrent.endTimeMs - nowMs
        : 30000 - (nowMs % 30000)
      : null;

  const consensus = deriveNextPaperConsensus(predictions, currentPeriod);
  const recentTen = draws.slice(0, 10);
  const prevColorLabel = latestDraw
    ? latestDraw.color.charAt(0).toUpperCase() + latestDraw.color.slice(1)
    : "—";
  const prevSizeLabel = latestDraw ? (latestDraw.size === "big" ? "Big" : "Small") : "—";

  return (
    <section aria-label="Live game and recent results" className="grid gap-4 lg:grid-cols-12">
      <div className="desk-panel flex min-w-0 flex-col justify-between rounded-xl p-4 lg:col-span-4">
        <div className="mb-3 flex items-center gap-2">
          <Clock3 className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Live Game — WinGo 30s</h2>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Current Period</p>
            <p className="tabular-nums-mono truncate text-base font-semibold sm:text-lg">
              {currentPeriod ?? "Waiting for draw…"}
            </p>
          </div>
          <div className="desk-panel-purple rounded-lg px-3 py-1.5 text-center">
            <p className="text-[10px] text-muted-foreground">Ends in</p>
            <p className="tabular-nums-mono text-base font-bold text-foreground">
              {msRemaining !== null ? formatCountdown(msRemaining) : "00:00:--"}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Last Result (Prev Period)</p>
            <p className="tabular-nums-mono text-xs text-foreground">
              {latestDraw?.period_number ?? "—"}
            </p>
          </div>
          {latestDraw ? (
            <div className="flex items-center gap-2">
              <span
                className={`tabular-nums-mono inline-flex h-8 w-8 items-center justify-center rounded-md text-sm font-bold ${digitColorClass(latestDraw.color)}`}
              >
                {latestDraw.result_number}
              </span>
              <span className="rounded-md bg-signal-big-soft px-2.5 py-1 text-xs font-semibold text-signal-big">
                {prevSizeLabel}
              </span>
              <span className="rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-foreground">
                {prevColorLabel}
              </span>
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">N/A</span>
          )}
        </div>
      </div>

      <div className="desk-panel-purple flex min-w-0 flex-col justify-between rounded-xl p-4 lg:col-span-4">
        <div className="mb-2 flex items-center gap-2">
          <Target className="h-4 w-4 text-status-observed" />
          <h2 className="text-sm font-semibold">Next Prediction (Paper)</h2>
        </div>
        <p className="tabular-nums-mono text-xs text-muted-foreground">
          Period: {consensus.period ?? currentPeriod ?? "—"}
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-5">
          <div
            className={`flex flex-col items-center justify-center rounded-lg px-3 py-3 text-center sm:col-span-3 ${
              consensus.signal === "big"
                ? "bg-signal-big/20 text-signal-big ring-1 ring-signal-big/40"
                : consensus.signal === "small"
                  ? "bg-primary/25 text-foreground ring-1 ring-primary/60"
                  : "bg-secondary/70 text-muted-foreground ring-1 ring-border"
            }`}
          >
            <span className="font-display text-xl font-bold">
              {consensus.signal === "big"
                ? "Big"
                : consensus.signal === "small"
                  ? "Small"
                  : "Abstain"}
            </span>
            <span className="mt-0.5 font-mono text-[11px] opacity-85">
              {consensus.signal === "big"
                ? "(5 – 9)"
                : consensus.signal === "small"
                  ? "(0 – 4)"
                  : "No majority signal"}
            </span>
          </div>
          <div className="flex items-center justify-center gap-2 rounded-lg border border-status-running/35 bg-status-running/10 px-3 py-2 sm:col-span-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-status-running" />
            <div className="min-w-0 text-left">
              <p className="text-[11px] font-semibold text-status-running">Consensus</p>
              <p className="tabular-nums-mono text-xs text-foreground">
                {consensus.totalModels
                  ? `${consensus.agreeing} / ${consensus.totalModels} Models`
                  : "N/A"}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="desk-panel flex min-w-0 flex-col justify-between rounded-xl p-4 lg:col-span-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Recent Results (Last 10)</h2>
          <span className="font-mono text-[10px] text-muted-foreground">Observed</span>
        </div>
        {recentTen.length ? (
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            {recentTen.map((d) => {
              const isBig = d.size === "big";
              return (
                <div
                  key={d.period_number}
                  title={`${d.period_number}: ${d.result_number} (${d.size}, ${d.color})`}
                  className="flex flex-col items-center gap-1"
                >
                  <span
                    className={`tabular-nums-mono inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold ${digitColorClass(d.color)}`}
                  >
                    {d.result_number}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold ${isBig ? "text-foreground" : "text-status-miss"}`}
                  >
                    {isBig ? "B" : "S"}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="py-4 text-center text-xs text-muted-foreground">No recent draws loaded.</p>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-4 border-t border-border/70 pt-2.5 font-mono text-[11px] text-muted-foreground">
          <span>B = Big (5 – 9)</span>
          <span>S = Small (0 – 4)</span>
        </div>
      </div>
    </section>
  );
}