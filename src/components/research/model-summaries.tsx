import { Cpu, LockKeyhole, ArrowUpRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatPct } from "@/components/signal-badges";
import { formatPkt } from "@/lib/research/metrics";
import { isOnlineResearchModelId } from "@/lib/research/runtime-state";
import {
  classifyModelConfigStatus,
  classifyPaperRuntimeStatus,
  paperStatusData,
  type EvaluationWindowScope,
  type MatchedDrawOutcome,
  type PaperTrackScope,
} from "./model-status-data";
import { StatusBadge, statusToneClass } from "./status-badge";
import type { ResearchData } from "./use-research";
const names: Record<string, string> = {
  bayesian_mixture: "Bayesian Order Mixture",
  accuracy_champion: "5-Member Accuracy Champion",
  lut_frozen: "Frozen Context LUT",
  lut_rolling: "Rolling Context LUT",
  markov_v1: "Markov v1",
  markov_v2: "Markov v2 Calibrated",
};
export function ModelSummaries({
  models,
  predictions = [],
  matchedDraws,
  windowScope = "all",
  trackScope = "paper_auto",
}: {
  models: ResearchData["models"];
  predictions?: ResearchData["predictions"];
  matchedDraws?: Record<string, MatchedDrawOutcome>;
  windowScope?: EvaluationWindowScope;
  trackScope?: PaperTrackScope;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Live model status">
      {models.map((m, index) => {
        const isRollingTrack = trackScope === "paper_rolling_exp";
        const eligibleForTrack = !isRollingTrack || isOnlineResearchModelId(m.model_id);
        const paper = paperStatusData(predictions, m.model_id, matchedDraws, {
          runMode: trackScope,
          window: windowScope,
        });
        const prevPaper = paperStatusData(predictions, m.model_id, matchedDraws, {
          runMode: trackScope,
          window: "previous",
        });
        const configStatus = classifyModelConfigStatus(m.status);
        const runtimeStatus = eligibleForTrack
          ? classifyPaperRuntimeStatus(paper)
          : { label: "FROZEN ONLY", tone: "abstain" as const };
        const metrics = [
          { label: "HIT", value: paper.hits, tone: "running", title: "Scored directional picks matching authoritative outcome" },
          { label: "MISS", value: paper.incorrect, tone: "miss", title: "Scored directional picks differing from authoritative outcome" },
          { label: "OBSERVED", value: paper.observed, tone: "observed", title: "Abstained periods whose authoritative draw arrived and was ingested without a directional pick" },
          { label: "ABSTAIN", value: paper.abstainPending, tone: "abstain", title: "Open abstained periods awaiting authoritative draw outcome" },
          { label: "PENDING", value: paper.pendingOnly, tone: "pending", title: "Unresolved directional picks whose draw exists awaiting DB resolution" },
          { label: "PREDICTED", value: paper.predicted, tone: "predicted", title: "Open directional picks awaiting their draw" },
        ] as const;
        return (
          <Card key={m.model_id} className="model-status-card min-w-0 overflow-hidden border-border/80 shadow-none transition-colors duration-200 hover:border-primary/40">
            <CardContent className="p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground"><Cpu className="h-3.5 w-3.5" /> MODEL {String(index + 1).padStart(2, "0")}</span>
                <StatusBadge label={configStatus.label} tone={configStatus.tone} title={`${configStatus.description} (${m.status}); separate from runtime paper evaluation`} />
              </div>
              <h3 className="min-h-10 text-sm font-semibold leading-5">{names[m.family] ?? m.display_name}</h3>
              <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{m.model_id}</p>
              <div className="mt-4 flex items-center justify-between gap-2 border-y border-border py-3">
                <span className="text-xs text-muted-foreground">Paper evaluation</span>
                <StatusBadge label={runtimeStatus.label} tone={runtimeStatus.tone} title={`${paper.processed.toLocaleString()} processed · ${paper.issued.toLocaleString()} issued`} />
              </div>
              <div className="flex items-end justify-between gap-3 py-4">
                <div><p className="mb-1 text-[10px] text-muted-foreground">Paper accuracy</p><strong className="font-mono text-3xl font-medium tabular-nums">{paper.accuracy === null ? "N/A" : formatPct(paper.accuracy)}</strong></div>
                <div className="text-right text-[10px] text-muted-foreground"><p>{paper.bets.toLocaleString()} scored · {paper.processed.toLocaleString()} proc</p><p className="mt-1">{paper.ci ? `${formatPct(paper.ci.low)} – ${formatPct(paper.ci.high)}` : "N/A"}</p><p className="mt-1">95% Wilson CI</p></div>
              </div>
              <dl className="grid grid-cols-3 gap-x-3 gap-y-4 border-y border-border py-4">
                {metrics.map((metric) => <div key={metric.label} title={metric.title}><dt className={`font-mono text-[9px] ${statusToneClass[metric.tone]}`}>{metric.label}</dt><dd className="mt-1 font-mono text-lg tabular-nums">{paper.issued ? metric.value.toLocaleString() : "N/A"}</dd></div>)}
              </dl>
              <div className="mt-3 flex justify-between gap-2 text-xs"><span className="text-muted-foreground">Current streak</span><span className={`font-mono ${paper.streak ? statusToneClass[paper.streakHit ? "running" : "miss"] : "text-muted-foreground"}`}>{paper.streak ?? "N/A"}</span></div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-[10px] text-muted-foreground"><span>Updated · PKT</span><span className="text-right font-mono">{paper.updatedAt ? formatPkt(paper.updatedAt, true).replace(" PKT", "") : "N/A"}</span></div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground"><span className="flex items-center gap-1"><LockKeyhole className="h-3 w-3" />Original state preserved</span><span>{windowScope === "fresh" ? `Prev paper ${prevPaper.accuracy === null ? "N/A" : `${formatPct(prevPaper.accuracy)} (${prevPaper.hits}/${prevPaper.bets})`}` : `Historical accuracy ${m.accuracy === null ? "N/A" : formatPct(m.accuracy)}`}</span></div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
export function ResearchHeading({
  title,
  subtitle,
  link,
}: {
  title: string;
  subtitle: string;
  link?: boolean;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {link && (
        <Button asChild variant="ghost" size="sm">
          <Link to="/models">
            Model laboratory <ArrowUpRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      )}
    </div>
  );
}
