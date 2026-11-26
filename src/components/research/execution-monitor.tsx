import { useEffect, useState } from "react";
import { executionSynchronization, type Simulation } from "@/lib/research/paper-execution";
import { classifyPredictionStatus, MODEL_SHORT_NAMES } from "./model-status-data";
import { StatusBadge } from "./status-badge";
import type { ResearchData } from "./use-research";

export function ExecutionMonitor({ data, session }: { data: ResearchData; session: Simulation }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const model = session.settings?.modelId;
  const latest = [...data.predictions]
    .filter((p) => p.run_mode === "paper_auto" && (!model || p.model_id === model))
    .sort((a, b) => b.period_number.localeCompare(a.period_number))[0];
  const sync =
    now === null
      ? null
      : executionSynchronization(
          now,
          data.lastDraw?.period_number ?? null,
          latest?.period_number ?? null,
        );
  const actual = latest ? classifyPredictionStatus(latest, data.matchedDraws) : null;
  const disconnected = session.status === "DISCONNECTED";
  return (
    <section className="desk-panel rounded-lg p-4" aria-label="Read-only execution synchronization">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">WinGo 30s · Read-only Monitoring</h2>
        <StatusBadge
          label={disconnected ? "DISCONNECTED" : (sync?.connection ?? "UNKNOWN")}
          tone={
            disconnected || sync?.connection === "STALE" || sync?.connection === "INVALID"
              ? "miss"
              : sync?.connection === "CONNECTED"
                ? "running"
                : "pending"
          }
        />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Selected model", model ? (MODEL_SHORT_NAMES[model] ?? model) : "Select a model"],
          ["Current period (UTC-derived)", sync?.currentPeriod ?? "—"],
          ["Countdown (local clock)", sync ? `${sync.countdown}s` : "—"],
          ["Latest completed period", data.lastDraw?.period_number ?? "—"],
          ["Recorded prediction period", latest?.period_number ?? "—"],
          ["Recorded prediction", latest?.predicted_size ?? "Abstain"],
          [
            "Actual recorded result",
            actual?.actualSize ? `${actual.actualSize} (${actual.actualNumber ?? "—"})` : "Pending",
          ],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className="break-words font-mono text-xs">{value}</p>
          </div>
        ))}
        <div>
          <p className="text-[11px] text-muted-foreground">Research status</p>
          <StatusBadge
            label={actual?.status === "PREDICTED" ? "PENDING" : (actual?.status ?? "PENDING")}
            tone={actual?.tone ?? "pending"}
          />
        </div>
      </div>
      <p
        role="status"
        className={`mt-3 text-xs ${sync?.mismatch ? "text-status-pending" : "text-signal-big"}`}
      >
        {sync?.mismatch
          ? "Period mismatch — latest model prediction does not match current clock period; stale admission is rejected."
          : "Period check: no mismatch detected."}
      </p>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Recorded outcomes and ingestion freshness only; countdown uses the device clock, not an
        authenticated provider clock. No external betting page is connected.
      </p>
    </section>
  );
}
