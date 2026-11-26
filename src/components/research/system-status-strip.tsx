import { Activity, Archive, Database, LockKeyhole, Radio, Timer } from "lucide-react";
import type { getLiveDataStatus } from "@/functions/wingo.functions";
import type { ResearchData } from "./use-research";
import { paperStatusData } from "./model-status-data";
import { StatusBadge, type StatusTone } from "./status-badge";

export function SystemStatusStrip({ health, predictions }: { health: Awaited<ReturnType<typeof getLiveDataStatus>> | null; predictions: ResearchData["predictions"] }) {
  const d = health?.authorized ? health : null;
  const paper = paperStatusData(predictions);
  // Outcome collection proves only collection, not a successful paper evaluation.
  const recentPaper = Boolean(d?.dataFreshness === "fresh" && paper.updatedAt && d.latestDrawnAt && Math.abs(Date.parse(d.latestDrawnAt) - Date.parse(paper.updatedAt)) <= 120000);
  const indicators: { label: string; value: string; detail: string; tone: StatusTone; icon: typeof Activity }[] = [
    { label: "Live Data Collection", value: !d ? "N/A" : d.connectionStatus === "connected" && d.dataFreshness === "fresh" ? "RUNNING" : "PAUSED", detail: d ? `${d.latencyMs ?? "N/A"} ms · ${d.dataFreshness}` : "N/A", tone: d?.connectionStatus === "connected" && d.dataFreshness === "fresh" ? "running" : "paused", icon: Radio },
    { label: "Paper Evaluation", value: recentPaper ? "RECENT ACTIVITY" : paper.issued ? "RECORDED" : "N/A", detail: `${paper.pending} pending · ${paper.observed} observed`, tone: recentPaper ? "running" : "abstain", icon: Activity },
    { label: "Cloud Scheduler", value: !d ? "N/A" : d.schedulerHeartbeat === "receiving" ? "RUNNING" : d.schedulerHeartbeat === "overdue" ? "PAUSED" : "N/A", detail: "1 minute · delivery evidence", tone: d?.schedulerHeartbeat === "receiving" ? "running" : "paused", icon: Timer },
    { label: "Database Connection", value: d ? d.databaseStatus.toUpperCase() : "N/A", detail: "Read connectivity", tone: d ? "running" : "abstain", icon: Database },
    { label: "Historical Data", value: d ? "RECORDED" : "N/A", detail: d ? `${d.historicalGapCount.toLocaleString()} missing periods` : "N/A", tone: "observed", icon: Archive },
    { label: "Real Bet", value: "LOCKED / OFF", detail: "Research only", tone: "miss", icon: LockKeyhole },
  ];
  return <section aria-label="System status" className="grid grid-cols-1 gap-x-5 gap-y-4 border-y border-border py-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">{indicators.map((s) => <div key={s.label} className="min-w-0"><p className="mb-2 flex items-center gap-2 text-[11px] text-muted-foreground"><s.icon className="h-3.5 w-3.5 shrink-0" />{s.label}</p><StatusBadge label={s.value} tone={s.tone} /><p className="mt-2 text-[10px] text-muted-foreground">{s.detail}</p></div>)}</section>;
}