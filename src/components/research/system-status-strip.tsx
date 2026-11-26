import { CalendarClock, Database, HardDrive, LockKeyhole, Target, Wifi } from "lucide-react";
import type { getLiveDataStatus } from "@/functions/wingo.functions";
import type { ResearchData } from "./use-research";
import { paperStatusData, type MatchedDrawOutcome } from "./model-status-data";
import { statusToneClass, type StatusTone } from "./status-badge";
import datasetManifest from "@/lib/research/dataset-manifest.json";

export function SystemStatusStrip({
  health,
  predictions,
  matchedDraws,
}: {
  health: Awaited<ReturnType<typeof getLiveDataStatus>> | null;
  predictions: ResearchData["predictions"];
  matchedDraws?: Record<string, MatchedDrawOutcome>;
}) {
  const d = health?.authorized ? health : null;
  const paper = paperStatusData(predictions, undefined, matchedDraws);
  const recentPaper = Boolean(
    d?.dataFreshness === "fresh" &&
      paper.updatedAt &&
      d.latestDrawnAt &&
      Math.abs(Date.parse(d.latestDrawnAt) - Date.parse(paper.updatedAt)) <= 180000,
  );
  const stagingCount =
    datasetManifest.datasets["data/staging/wingo/30s/incremental_20261113T060230Z.jsonl"]
      .record_count;
  const gapCount =
    d?.historicalGapCount ?? datasetManifest.historical_recovery.verified_missing_at_recovery_check;
  const liveConnected = Boolean(d && d.connectionStatus === "connected" && d.dataFreshness === "fresh");
  const latencyLabel =
    d?.latencyMs != null ? `(${(d.latencyMs / 1000).toFixed(2)}s)` : d ? d.dataFreshness : "Checking…";

  const cards: {
    label: string;
    value: string;
    detail: string;
    tone: StatusTone;
    panel: string;
    icon: typeof Wifi;
  }[] = [
    {
      label: "Live Data",
      value: !d ? "CHECKING" : liveConnected ? "CONNECTED" : "PAUSED",
      detail: latencyLabel,
      tone: liveConnected ? "running" : "paused",
      panel: liveConnected ? "desk-panel-green" : "desk-panel",
      icon: Wifi,
    },
    {
      label: "Paper Evaluation",
      value: recentPaper ? "AUTO / ACTIVE" : paper.issued ? "RECORDED" : "IDLE",
      detail: `${paper.processed.toLocaleString()} resolved · ${paper.pending} pend${paper.observed ? ` · ${paper.observed.toLocaleString()} obs` : ""}`,
      tone: recentPaper ? "running" : paper.issued ? "predicted" : "abstain",
      panel: recentPaper ? "desk-panel-green" : "desk-panel",
      icon: Target,
    },
    {
      label: "Cloud Scheduler",
      value:
        !d
          ? "CHECKING"
          : d.schedulerHeartbeat === "receiving"
            ? "1-MIN RECURRING"
            : d.schedulerHeartbeat === "overdue"
              ? "OVERDUE"
              : "UNVERIFIED",
      detail: "Persisted deliveries",
      tone: d?.schedulerHeartbeat === "receiving" ? "running" : "paused",
      panel: d?.schedulerHeartbeat === "receiving" ? "desk-panel-green" : "desk-panel",
      icon: CalendarClock,
    },
    {
      label: "Database",
      value: d?.databaseStatus === "connected" ? "HEALTHY" : "CHECKING",
      detail: d ? `${d.totalStoredRecords.toLocaleString()} draws` : "Read connectivity",
      tone: d?.databaseStatus === "connected" ? "running" : "paused",
      panel: d?.databaseStatus === "connected" ? "desk-panel-green" : "desk-panel",
      icon: Database,
    },
    {
      label: "Historical Data",
      value: stagingCount.toLocaleString(),
      detail: `(+${gapCount.toLocaleString()} gap)`,
      tone: "predicted",
      panel: "desk-panel",
      icon: HardDrive,
    },
    {
      label: "Real Bet",
      value: "LOCKED / OFF",
      detail: "Research mode only",
      tone: "miss",
      panel: "desk-panel-red",
      icon: LockKeyhole,
    },
  ];

  return (
    <section
      aria-label="System status"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
    >
      {cards.map((s) => (
        <div
          key={s.label}
          className={`${s.panel} flex min-w-0 items-center gap-3 rounded-xl px-3.5 py-3`}
        >
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-current/10 ${statusToneClass[s.tone]}`}
          >
            <s.icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-muted-foreground">{s.label}</p>
            <p
              className={`truncate font-mono text-xs font-bold tracking-tight ${statusToneClass[s.tone]}`}
            >
              {s.value}
            </p>
            <p className="truncate font-mono text-[10px] text-muted-foreground">{s.detail}</p>
          </div>
        </div>
      ))}
    </section>
  );
}