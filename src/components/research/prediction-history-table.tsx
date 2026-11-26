import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPkt } from "@/lib/research/metrics";
import { formatPredictionScore } from "@/lib/research/calibration";
import { FRESH_EVALUATION_START_PERIOD } from "@/lib/research/paper-eval";
import { formatPct } from "@/components/signal-badges";
import {
  filterPredictionHistory,
  MODEL_SHORT_NAMES,
  summarizeStatusCounts,
  type EvaluationWindowScope,
  type MatchedDrawOutcome,
  type PredictionStatusLabel,
} from "./model-status-data";
import { StatusBadge } from "./status-badge";
import type { ResearchData } from "./use-research";

const PAGE_SIZE = 25;
const STATUSES: PredictionStatusLabel[] = [
  "HIT",
  "MISS",
  "OBSERVED",
  "ABSTAIN",
  "PENDING",
  "PREDICTED",
];

export function PredictionHistoryTable({
  predictions,
  matchedDraws,
  models,
  onRefresh,
  isFetching,
  syncedEpoch,
  syncedTrack,
}: {
  predictions: ResearchData["predictions"];
  matchedDraws?: Record<string, MatchedDrawOutcome>;
  models: ResearchData["models"];
  onRefresh?: () => void;
  isFetching?: boolean;
  syncedEpoch?: EvaluationWindowScope;
  syncedTrack?: string;
}) {
  const [modelId, setModelId] = useState("all");
  const [track, setTrack] = useState(syncedTrack ?? "paper_auto");
  const [status, setStatus] = useState("all");
  const [date, setDate] = useState("");
  const [epoch, setEpoch] = useState<EvaluationWindowScope>(syncedEpoch ?? "all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (syncedEpoch !== undefined) {
      setEpoch(syncedEpoch);
      setPage(1);
    }
  }, [syncedEpoch]);

  useEffect(() => {
    if (syncedTrack !== undefined) {
      setTrack(syncedTrack);
      setPage(1);
    }
  }, [syncedTrack]);

  const tracks = useMemo(
    () => [...new Set(predictions.map((p) => p.run_mode))].sort(),
    [predictions],
  );

  const filtered = useMemo(
    () => filterPredictionHistory(predictions, matchedDraws, { modelId, track, status, date, epoch }),
    [predictions, matchedDraws, modelId, track, status, date, epoch],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const statusCounts = useMemo(() => {
    return summarizeStatusCounts(filtered.map((r) => r.classified));
  }, [filtered]);

  const resetPage = () => setPage(1);
  const scopeDiverges =
    (syncedEpoch !== undefined && epoch !== syncedEpoch) ||
    (syncedTrack !== undefined && track !== syncedTrack) ||
    modelId !== "all" ||
    status !== "all" ||
    Boolean(date);
  const epochLabel =
    epoch === "fresh"
      ? `Fresh (≥ ${FRESH_EVALUATION_START_PERIOD})`
      : epoch === "previous"
        ? `Previous (< ${FRESH_EVALUATION_START_PERIOD})`
        : "All periods";
  const trackLabel =
    track === "all"
      ? "All tracks (includes historical)"
      : track === "historical"
        ? "Historical tracks only"
        : track === "paper_auto"
          ? "paper_auto (Frozen)"
          : track === "paper_rolling_exp"
            ? "paper_rolling_exp (Rolling)"
            : track;

  return (
    <section className="desk-panel min-w-0 rounded-xl p-4" aria-label="Prediction history">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Prediction History</h2>
            <span className="rounded bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
              Scope: {epochLabel} · {trackLabel}
            </span>
            {syncedEpoch !== undefined && syncedTrack !== undefined && scopeDiverges && (
              <button
                type="button"
                onClick={() => {
                  setEpoch(syncedEpoch);
                  setTrack(syncedTrack);
                  setModelId("all");
                  setStatus("all");
                  setDate("");
                  resetPage();
                }}
                className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary hover:bg-primary/20"
              >
                Custom filter · Sync with dashboard
              </button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {filtered.length.toLocaleString()} matching records · auto-refreshes every 30s · matched
            by period number
          </p>
        </div>
        {onRefresh && (
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={isFetching}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <StatusBadge
          label={`ACC ${statusCounts.accuracy === null ? "N/A" : formatPct(statusCounts.accuracy, 1)} (n=${statusCounts.scored})`}
          tone="predicted"
        />
        <StatusBadge label={`HIT ${statusCounts.HIT}`} tone="running" />
        <StatusBadge label={`MISS ${statusCounts.MISS}`} tone="miss" />
        <StatusBadge label={`OBSERVED ${statusCounts.OBSERVED}`} tone="observed" />
        <StatusBadge label={`ABSTAIN ${statusCounts.ABSTAIN}`} tone="abstain" />
        <StatusBadge label={`PENDING ${statusCounts.PENDING}`} tone="pending" />
        <StatusBadge label={`PREDICTED ${statusCounts.PREDICTED}`} tone="predicted" />
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Select
          value={epoch}
          onValueChange={(v) => {
            setEpoch(v as EvaluationWindowScope);
            resetPage();
          }}
        >
          <SelectTrigger aria-label="Filter by evaluation window">
            <SelectValue placeholder="Evaluation window" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All periods</SelectItem>
            <SelectItem value="fresh">Fresh (≥ {FRESH_EVALUATION_START_PERIOD.slice(-4)})</SelectItem>
            <SelectItem value="previous">
              Previous (&lt; {FRESH_EVALUATION_START_PERIOD.slice(-4)})
            </SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={track}
          onValueChange={(v) => {
            setTrack(v);
            resetPage();
          }}
        >
          <SelectTrigger aria-label="Filter by research track">
            <SelectValue placeholder="Research track" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tracks ({predictions.length})</SelectItem>
            <SelectItem value="paper_auto">paper_auto (Frozen)</SelectItem>
            <SelectItem value="historical">Historical tracks only</SelectItem>
            {tracks
              .filter((t) => t !== "paper_auto")
              .map((t) => (
                <SelectItem key={t} value={t}>
                  {t === "paper_rolling_exp" ? "paper_rolling_exp (Rolling)" : t}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>

        <Select
          value={modelId}
          onValueChange={(v) => {
            setModelId(v);
            resetPage();
          }}
        >
          <SelectTrigger aria-label="Filter by model">
            <SelectValue placeholder="Model" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All 6 models</SelectItem>
            {models.map((m) => (
              <SelectItem key={m.model_id} value={m.model_id}>
                {MODEL_SHORT_NAMES[m.model_id] ?? m.display_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            resetPage();
          }}
        >
          <SelectTrigger aria-label="Filter by status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            resetPage();
          }}
          aria-label="Filter by PKT date"
        />
      </div>

      {pageRows.length === 0 ? (
        <div className="rounded-lg border border-border/60 bg-background/40 px-4 py-10 text-center text-xs text-muted-foreground">
          No predictions match the selected filters. Try switching track to &ldquo;All tracks&rdquo;
          or clearing the date filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-border/70 text-[11px]">
                <TableHead>Period</TableHead>
                <TableHead>PKT Time</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Prediction</TableHead>
                <TableHead>Score</TableHead>
                <TableHead>Actual Result</TableHead>
                <TableHead className="text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map(({ prediction: p, classified }) => {
                const pred = p.predicted_size
                  ? p.predicted_size === "big"
                    ? "Big"
                    : "Small"
                  : "Abstain";
                const score = formatPredictionScore(p);
                const actual = classified.actualSize
                  ? `${classified.actualSize === "big" ? "Big" : "Small"}${classified.actualNumber !== null ? ` (${classified.actualNumber})` : ""}`
                  : "Pending";
                return (
                  <TableRow key={p.id} className="border-border/50 text-xs">
                    <TableCell className="tabular-nums-mono text-[11px]">
                      {p.period_number}
                      <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-[9px] text-muted-foreground">
                        {p.run_mode}
                      </span>
                    </TableCell>
                    <TableCell
                      title={p.issued_at_utc}
                      className="tabular-nums-mono text-[11px] text-muted-foreground"
                    >
                      {formatPkt(p.issued_at_utc, true)}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {MODEL_SHORT_NAMES[p.model_id] ?? p.model_id}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          p.predicted_size === "big"
                            ? "bg-signal-big-soft text-signal-big"
                            : p.predicted_size === "small"
                              ? "bg-primary/20 text-primary"
                              : "bg-signal-abstain-soft text-signal-abstain"
                        }`}
                      >
                        {pred}
                      </span>
                    </TableCell>
                    <TableCell
                      title={score.detail}
                      className="tabular-nums-mono whitespace-nowrap text-[11px] text-muted-foreground"
                    >
                      {score.display}
                    </TableCell>
                    <TableCell className="tabular-nums-mono text-xs">{actual}</TableCell>
                    <TableCell className="text-right">
                      <StatusBadge label={classified.status} tone={classified.tone} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        <span>
          Page {safePage} of {totalPages} ({filtered.length.toLocaleString()} records)
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={safePage <= 1}
            onClick={() => setPage((n) => Math.max(1, n - 1))}
          >
            <ChevronLeft className="mr-1 h-3.5 w-3.5" />
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={safePage >= totalPages}
            onClick={() => setPage((n) => Math.min(totalPages, n + 1))}
          >
            Next
            <ChevronRight className="ml-1 h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </section>
  );
}