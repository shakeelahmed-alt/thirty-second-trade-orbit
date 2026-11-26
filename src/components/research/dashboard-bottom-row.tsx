import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  History,
  LockKeyhole,
  RefreshCw,
  Target,
} from "lucide-react";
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
import type { getLiveDataStatus } from "@/functions/wingo.functions";
import { FRESH_EVALUATION_START_PERIOD, isInFreshEvaluationWindow } from "@/lib/research/paper-eval";
import {
  classifyPredictionStatus,
  MODEL_SHORT_NAMES,
  paperStatusData,
  type EvaluationWindowScope,
  type MatchedDrawOutcome,
  type PaperTrackScope,
} from "./model-status-data";
import { StatusBadge, statusToneClass, type StatusTone } from "./status-badge";
import type { ResearchData } from "./use-research";

export function DashboardBottomRow({
  predictions,
  matchedDraws,
  health,
  windowScope = "all",
  trackScope = "paper_auto",
}: {
  predictions: ResearchData["predictions"];
  matchedDraws?: Record<string, MatchedDrawOutcome>;
  health: Awaited<ReturnType<typeof getLiveDataStatus>> | null;
  windowScope?: EvaluationWindowScope;
  trackScope?: PaperTrackScope;
}) {
  const overall = paperStatusData(predictions, undefined, matchedDraws, {
    runMode: trackScope,
    window: windowScope,
  });
  const overallAll = paperStatusData(predictions, undefined, matchedDraws, {
    runMode: trackScope,
    window: "all",
  });
  const counterpartScope: EvaluationWindowScope =
    windowScope === "fresh" ? "previous" : "fresh";
  const counterpart = paperStatusData(predictions, undefined, matchedDraws, {
    runMode: trackScope,
    window: counterpartScope,
  });
  const d = health?.authorized ? health : null;

  // Show newest active directional predictions (HIT/MISS/PREDICTED) first so outcomes are visible at a glance.
  const sortedAll = [...predictions].sort(
    (a, b) =>
      b.period_number.localeCompare(a.period_number) ||
      b.issued_at_utc.localeCompare(a.issued_at_utc),
  );
  const paperRows = sortedAll.filter((p) => {
    if (p.run_mode !== trackScope) return false;
    if (windowScope === "fresh") return isInFreshEvaluationWindow(p);
    if (windowScope === "previous") return !isInFreshEvaluationWindow(p);
    return true;
  });
  const directionalPaper = paperRows.filter((p) => !p.abstained);
  const recentFive = (directionalPaper.length ? directionalPaper : paperRows).slice(0, 5);

  const pct = overall.accuracy === null ? 0 : Math.round(overall.accuracy * 1000) / 10;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const arcLength = circumference * 0.72;
  const dashOffset = arcLength * (1 - Math.min(100, Math.max(0, pct)) / 100);

  const recentPaper = Boolean(
    d?.dataFreshness === "fresh" &&
      overallAll.updatedAt &&
      d.latestDrawnAt &&
      Math.abs(Date.parse(d.latestDrawnAt) - Date.parse(overallAll.updatedAt)) <= 180000,
  );
  const liveActive = Boolean(d?.connectionStatus === "connected" && d?.dataFreshness === "fresh");
  const scopeTitle =
    windowScope === "fresh" ? "Fresh" : windowScope === "previous" ? "Previous" : "All-Time";
  const trackTitle = trackScope === "paper_rolling_exp" ? "Rolling" : "Frozen";
  const windowDetail =
    windowScope === "fresh"
      ? `≥ ${FRESH_EVALUATION_START_PERIOD}`
      : windowScope === "previous"
        ? `< ${FRESH_EVALUATION_START_PERIOD}`
        : "All periods";

  const activities: { label: string; state: string; tone: StatusTone; icon: typeof CheckCircle2 }[] =
    [
      {
        label: "Live Data Collection",
        state: liveActive ? "Active" : d ? "Paused" : "Checking",
        tone: liveActive ? "running" : "paused",
        icon: CheckCircle2,
      },
      {
        label: "Paper Evaluation",
        state: recentPaper ? "Active" : overallAll.issued ? "Recorded" : "Idle",
        tone: recentPaper ? "running" : overallAll.issued ? "predicted" : "abstain",
        icon: CheckCircle2,
      },
      {
        label: "Cloud Scheduler",
        state:
          d?.schedulerHeartbeat === "receiving"
            ? "Running"
            : d?.schedulerHeartbeat === "overdue"
              ? "Overdue"
              : "Unverified",
        tone: d?.schedulerHeartbeat === "receiving" ? "running" : "paused",
        icon: RefreshCw,
      },
      {
        label: "Database Connection",
        state: d?.databaseStatus === "connected" ? "Healthy" : "Checking",
        tone: d?.databaseStatus === "connected" ? "running" : "paused",
        icon: CheckCircle2,
      },
      {
        label: "Real Bet Execution",
        state: "Locked",
        tone: "miss",
        icon: LockKeyhole,
      },
    ];

  return (
    <section aria-label="Overall performance, prediction history and system activity" className="grid gap-4 lg:grid-cols-12">
      <div className="desk-panel-purple min-w-0 rounded-xl p-4 lg:col-span-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-status-observed" />
            <h2 className="text-sm font-semibold">
              Overall ({scopeTitle} · {trackTitle})
            </h2>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground">
            Cov {overall.coverage === null ? "N/A" : formatPct(overall.coverage, 1)}
          </span>
        </div>
        <p className="mb-3 font-mono text-[10px] text-muted-foreground">
          Scope: {trackScope} · {windowDetail}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
            <svg viewBox="0 0 110 110" className="h-28 w-28 -rotate-[220deg]">
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="10"
                strokeDasharray={`${arcLength} ${circumference}`}
                strokeLinecap="round"
                className="text-secondary"
              />
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="10"
                strokeDasharray={`${arcLength} ${circumference}`}
                strokeDashoffset={overall.accuracy === null ? arcLength : dashOffset}
                strokeLinecap="round"
                className="text-status-running transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="tabular-nums-mono text-xl font-bold">
                {overall.accuracy === null ? "N/A" : `${pct.toFixed(1)}%`}
              </span>
              <span className="text-[10px] text-muted-foreground">Overall Accuracy</span>
            </div>
          </div>

          <dl className="grid min-w-[160px] flex-1 grid-cols-1 gap-1.5 text-xs">
            <div className="flex items-center justify-between gap-2 rounded bg-secondary/50 px-2.5 py-1.5">
              <dt className="whitespace-nowrap text-muted-foreground">Total (DB / Issued)</dt>
              <dd className="tabular-nums-mono whitespace-nowrap font-semibold">
                {overall.processed.toLocaleString()} / {overall.issued.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded bg-status-running/10 px-2.5 py-1.5">
              <dt className="text-status-running">HIT</dt>
              <dd className="tabular-nums-mono font-semibold text-status-running">
                {overall.hits.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded bg-status-miss/10 px-2.5 py-1.5">
              <dt className="text-status-miss">MISS</dt>
              <dd className="tabular-nums-mono font-semibold text-status-miss">
                {overall.incorrect.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded bg-status-observed/10 px-2.5 py-1.5">
              <dt
                className="text-status-observed"
                title="Abstained periods whose authoritative draw arrived and was ingested"
              >
                OBSERVED
              </dt>
              <dd className="tabular-nums-mono font-semibold text-status-observed">
                {overall.observed.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 rounded bg-secondary/50 px-2.5 py-1.5">
              <dt
                className="whitespace-nowrap text-muted-foreground"
                title="Open lifecycle counts awaiting outcome or resolution: ABSTAIN (open abstentions), PENDING (directional with draw awaiting DB resolution), PREDICTED (open directional picks)"
              >
                ABS · PND · PRD
              </dt>
              <dd className="tabular-nums-mono whitespace-nowrap font-semibold text-muted-foreground">
                {overall.abstainPending.toLocaleString()} · {overall.pendingOnly.toLocaleString()} ·{" "}
                {overall.predicted.toLocaleString()}
              </dd>
            </div>
          </dl>
        </div>

        <p className="mt-3 border-t border-border/60 pt-2 font-mono text-[10px] text-muted-foreground">
          95% Wilson CI:{" "}
          {overall.ci
            ? `${formatPct(overall.ci.low, 1)} – ${formatPct(overall.ci.high, 1)} (n=${overall.bets})`
            : "Awaiting scored predictions"}
        </p>
        <p className="mt-1 font-mono text-[10px] text-muted-foreground">
          {counterpartScope === "previous"
            ? `Previous (<${FRESH_EVALUATION_START_PERIOD.slice(-4)}): `
            : `Fresh (≥${FRESH_EVALUATION_START_PERIOD.slice(-4)}): `}
          {counterpart.accuracy === null
            ? `N/A (${counterpart.issued} issued)`
            : `${formatPct(counterpart.accuracy, 1)} · ${counterpart.hits} HIT / ${counterpart.incorrect} MISS (n=${counterpart.bets})`}
        </p>
      </div>

      <div className="desk-panel min-w-0 rounded-xl p-4 lg:col-span-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">
              Recent 5 ({scopeTitle} · {trackTitle})
            </h2>
          </div>
          <Link
            to="/predictions"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            Full ledger ({predictions.length.toLocaleString()})
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentFive.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            No {scopeTitle.toLowerCase()} {trackScope} predictions recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border/70 text-[11px]">
                  <TableHead className="px-1.5">Period</TableHead>
                  <TableHead className="px-1.5">Prediction</TableHead>
                  <TableHead className="px-1.5">Result</TableHead>
                  <TableHead className="px-1.5 text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentFive.map((p) => {
                  const c = classifyPredictionStatus(p, matchedDraws);
                  const pred = p.predicted_size
                    ? p.predicted_size === "big"
                      ? "Big"
                      : "Small"
                    : "Abstain";
                  const res = c.actualSize
                    ? `${c.actualSize === "big" ? "Big" : "Small"}${c.actualNumber !== null ? ` (${c.actualNumber})` : ""}`
                    : "Pending";
                  return (
                    <TableRow key={p.id} className="border-border/50 text-xs">
                      <TableCell className="px-1.5 py-2">
                        <p className="tabular-nums-mono text-[11px]">{p.period_number}</p>
                        <p className="truncate text-[9px] text-muted-foreground">
                          {MODEL_SHORT_NAMES[p.model_id] ?? p.model_id}
                        </p>
                      </TableCell>
                      <TableCell className="px-1.5 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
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
                      <TableCell className="tabular-nums-mono px-1.5 py-2 text-[11px]">
                        {res}
                      </TableCell>
                      <TableCell className="px-1.5 py-2 text-right">
                        <StatusBadge label={c.status} tone={c.tone} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="desk-panel min-w-0 rounded-xl p-4 lg:col-span-3">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">System Activity</h2>
          </div>
          <Link to="/health" className="text-[11px] text-primary hover:underline">
            Logs →
          </Link>
        </div>
        <ul className="space-y-2">
          {activities.map((a) => (
            <li
              key={a.label}
              className="flex items-center justify-between gap-1.5 rounded-lg border border-border/50 bg-background/35 px-2.5 py-2 text-[11px]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <a.icon className={`h-3.5 w-3.5 shrink-0 ${statusToneClass[a.tone]}`} />
                <span className="truncate">{a.label}</span>
              </span>
              <StatusBadge label={a.state} tone={a.tone} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}