import { Check, Minus, Target, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPct } from "@/components/signal-badges";
import { formatPkt } from "@/lib/research/metrics";
import { FRESH_EVALUATION_START_PERIOD } from "@/lib/research/paper-eval";
import { isOnlineResearchModelId } from "@/lib/research/runtime-state";
import {
  classifyModelConfigStatus,
  classifyPaperRuntimeStatus,
  MODEL_SHORT_NAMES,
  paperStatusData,
  type EvaluationWindowScope,
  type MatchedDrawOutcome,
  type PaperTrackScope,
} from "./model-status-data";
import { StatusBadge, statusToneClass } from "./status-badge";
import type { ResearchData } from "./use-research";

const MODEL_ORDER = [
  "wingo_30s_size_v1",
  "wingo_30s_size_v2",
  "wingo_30s_size_lut_agree_v0",
  "wingo_30s_size_lut_rolling_v0",
  "wingo_30s_size_accuracy_champion",
  "wingo_30s_size_bayesian_order_mixture_v0",
];

export function ModelLiveTable({
  models,
  predictions,
  matchedDraws,
  windowScope = "all",
  trackScope = "paper_auto",
}: {
  models: ResearchData["models"];
  predictions: ResearchData["predictions"];
  matchedDraws?: Record<string, MatchedDrawOutcome>;
  windowScope?: EvaluationWindowScope;
  trackScope?: PaperTrackScope;
}) {
  const ordered = [...models].sort((a, b) => {
    const ia = MODEL_ORDER.indexOf(a.model_id);
    const ib = MODEL_ORDER.indexOf(b.model_id);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  const windowLabel =
    windowScope === "fresh"
      ? `Fresh ≥ ${FRESH_EVALUATION_START_PERIOD}`
      : windowScope === "previous"
        ? `Previous < ${FRESH_EVALUATION_START_PERIOD}`
        : "All-Time";
  const trackLabel =
    trackScope === "paper_rolling_exp" ? "paper_rolling_exp · Rolling" : "paper_auto · Frozen";

  return (
    <section className="desk-panel min-w-0 rounded-xl p-4" aria-label="Model live status">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Target className="h-4 w-4 text-status-observed" />
          <h2 className="text-sm font-semibold">Model Live Status (6 Models)</h2>
          <span className="rounded bg-primary/15 px-2 py-0.5 font-mono text-[10px] text-primary">
            {trackLabel}
          </span>
          <span className="rounded bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
            {windowLabel}
          </span>
        </div>
        <Link to="/models" className="text-xs text-primary hover:underline">
          Historical snapshots &amp; lab →
        </Link>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border/70 text-[10px]">
              <TableHead className="w-5 px-1.5">#</TableHead>
              <TableHead className="px-1.5">Model (ID)</TableHead>
              <TableHead className="px-1.5">Status / Paper</TableHead>
              <TableHead className="px-1 text-right">HIT</TableHead>
              <TableHead className="px-1 text-right">MISS</TableHead>
              <TableHead className="px-1 text-right" title="Abstained periods with ingested authoritative outcome">
                OBS
              </TableHead>
              <TableHead className="px-1 text-right" title="Open abstained periods awaiting draw outcome">
                ABS
              </TableHead>
              <TableHead className="px-1 text-right" title="Open directional picks (PENDING + PREDICTED)">
                Open
              </TableHead>
              <TableHead className="px-1 text-right" title="Resolved periods (HIT + MISS + OBS)">
                Proc
              </TableHead>
              <TableHead className="px-1.5 text-right">Accuracy (95% CI)</TableHead>
              <TableHead className="px-1.5 text-center">Streak / Max</TableHead>
              <TableHead className="px-1.5">Last Pred / Actual</TableHead>
              <TableHead className="px-1.5 text-right">Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordered.map((m, idx) => {
              const isRollingTrack = trackScope === "paper_rolling_exp";
              const eligibleForTrack = !isRollingTrack || isOnlineResearchModelId(m.model_id);
              const paper = paperStatusData(predictions, m.model_id, matchedDraws, {
                runMode: trackScope,
                window: windowScope,
              });
              const configStatus = classifyModelConfigStatus(m.status);
              const runtimeStatus = eligibleForTrack
                ? classifyPaperRuntimeStatus(paper)
                : { label: "FROZEN ONLY", tone: "abstain" as const };
              const lp = paper.lastPrediction;
              const predLabel = lp?.predicted_size
                ? lp.predicted_size === "big"
                  ? "Big"
                  : "Small"
                : lp
                  ? "Abstain"
                  : "—";
              const actualLabel = lp?.actual_size
                ? `${lp.actual_size === "big" ? "Big" : "Small"}${lp.actual_number !== null ? ` (${lp.actual_number})` : ""}`
                : "Pending";
              return (
                <TableRow key={m.model_id} className="border-border/50 text-[11px]">
                  <TableCell className="px-1.5 py-2 font-mono text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="px-1.5 py-2">
                    <p className="font-medium leading-tight">
                      {MODEL_SHORT_NAMES[m.model_id] ?? m.display_name}
                    </p>
                    <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">
                      {m.model_id}
                    </p>
                  </TableCell>
                  <TableCell className="px-1.5 py-2">
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge
                        label={configStatus.label}
                        tone={configStatus.tone}
                        title={configStatus.description}
                        compact
                      />
                      <StatusBadge
                        label={runtimeStatus.label}
                        tone={runtimeStatus.tone}
                        title={`Runtime paper evaluation: ${paper.processed.toLocaleString()} processed, ${paper.pending} awaiting draw`}
                        compact
                      />
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums-mono px-1 py-2 text-right font-semibold text-status-running">
                    {paper.hits}
                  </TableCell>
                  <TableCell className="tabular-nums-mono px-1 py-2 text-right font-semibold text-status-miss">
                    {paper.incorrect}
                  </TableCell>
                  <TableCell
                    className="tabular-nums-mono px-1 py-2 text-right text-status-observed"
                    title="Abstained periods whose authoritative draw arrived"
                  >
                    {paper.observed}
                  </TableCell>
                  <TableCell
                    className="tabular-nums-mono px-1 py-2 text-right text-status-abstain"
                    title="Open abstentions awaiting draw outcome"
                  >
                    {paper.abstainPending}
                  </TableCell>
                  <TableCell
                    className="tabular-nums-mono px-1 py-2 text-right font-semibold text-status-pending"
                    title={`${paper.pendingOnly} pending resolution · ${paper.predicted} open directional picks`}
                  >
                    {paper.pendingOnly + paper.predicted}
                  </TableCell>
                  <TableCell
                    className="tabular-nums-mono px-1 py-2 text-right text-muted-foreground"
                    title={`${paper.processed} resolved of ${paper.issued} issued`}
                  >
                    {paper.processed}
                  </TableCell>
                  <TableCell className="px-1.5 py-2 text-right">
                    <p className="tabular-nums-mono font-semibold">
                      {paper.accuracy === null ? "N/A" : formatPct(paper.accuracy, 1)}
                    </p>
                    <p className="tabular-nums-mono text-[9px] text-muted-foreground">
                      {paper.ci
                        ? `(${formatPct(paper.ci.low, 1)}–${formatPct(paper.ci.high, 1)})`
                        : "—"}
                    </p>
                  </TableCell>
                  <TableCell className="px-1.5 py-2 text-center">
                    {paper.streak ? (
                      <span
                        className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                          paper.streakHit
                            ? "bg-status-running/15 text-status-running"
                            : "bg-status-miss/15 text-status-miss"
                        }`}
                      >
                        {paper.streakHit ? `+${paper.streak}` : `-${paper.streak}`}
                      </span>
                    ) : (
                      <span className="font-mono text-[9px] text-muted-foreground">N/A</span>
                    )}
                    <p className="tabular-nums-mono mt-0.5 whitespace-nowrap text-[9px] text-muted-foreground">
                      <span className="text-status-running">+{paper.maxHitStreak}</span> /{" "}
                      <span className="text-status-miss">-{paper.maxMissStreak}</span>
                    </p>
                  </TableCell>
                  <TableCell className="px-1.5 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-medium">{predLabel}</span>
                      {lp?.status === "HIT" ? (
                        <Check className="h-3.5 w-3.5 text-status-running" />
                      ) : lp?.status === "MISS" ? (
                        <X className="h-3.5 w-3.5 text-status-miss" />
                      ) : (
                        <Minus className={`h-3 w-3 ${statusToneClass[lp?.tone ?? "abstain"]}`} />
                      )}
                    </div>
                    <p className="tabular-nums-mono text-[9px] text-muted-foreground">
                      {eligibleForTrack ? `Act: ${actualLabel}` : "Not in rolling track"}
                    </p>
                  </TableCell>
                  <TableCell className="tabular-nums-mono whitespace-nowrap px-1.5 py-2 text-right text-[9px] text-muted-foreground">
                    {paper.updatedAt ? (
                      <span title={formatPkt(paper.updatedAt)}>
                        <span className="block text-foreground/80">
                          {formatPkt(paper.updatedAt, true).replace(" PKT", "").split(", ")[1] ??
                            formatPkt(paper.updatedAt, true).replace(" PKT", "")}
                        </span>
                        <span className="block">
                          {formatPkt(paper.updatedAt, true).split(", ")[0]}
                        </span>
                      </span>
                    ) : (
                      "N/A"
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
        <span>
          {windowScope === "fresh" ? (
            <>
              Showing <strong className="text-foreground">Fresh</strong> ({trackScope}, ≥{" "}
              {FRESH_EVALUATION_START_PERIOD}). Preserved pre-boundary &amp; historical snapshots:
            </>
          ) : (
            <>
              Prospective <strong className="text-foreground">{trackScope}</strong> ({windowLabel}).
              Preserved historical snapshot accuracy stays separated:
            </>
          )}
        </span>
        <div className="flex flex-wrap gap-2 font-mono text-[10px]">
          {ordered.map((m) => {
            const prev = paperStatusData(predictions, m.model_id, matchedDraws, {
              runMode: trackScope,
              window: "previous",
            });
            return (
              <span key={m.model_id} className="rounded bg-secondary/70 px-1.5 py-0.5">
                {(MODEL_SHORT_NAMES[m.model_id] ?? m.display_name).split(" ")[0]}:{" "}
                {windowScope === "fresh"
                  ? prev.accuracy === null
                    ? "Prev N/A"
                    : `Prev ${formatPct(prev.accuracy, 1)} (${prev.hits}/${prev.bets})`
                  : m.accuracy === null
                    ? "N/A"
                    : formatPct(m.accuracy, 1)}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}