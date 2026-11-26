import {
  analyzeStreaks,
  countMetrics,
  pktDate,
  prepareEvidence,
  type PredictionEvidence,
} from "@/lib/research/metrics";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import {
  FRESH_EVALUATION_BOUNDARY,
  isInFreshEvaluationWindow,
  type AutomatedPaperRunMode,
  type EvaluationBoundary,
} from "@/lib/research/paper-eval";
import type { StatusTone } from "./status-badge";

export type EvaluationWindowScope = "fresh" | "previous" | "all";
export type PaperTrackScope = AutomatedPaperRunMode;

export interface PaperStatusOptions {
  runMode?: PaperTrackScope;
  window?: EvaluationWindowScope;
  boundary?: Pick<EvaluationBoundary, "startPeriod" | "startUtc">;
}

export interface MatchedDrawOutcome {
  result_number: number;
  size: string;
  color: string;
  drawn_at?: string | null;
}

export type PredictionStatusLabel =
  | "HIT"
  | "MISS"
  | "OBSERVED"
  | "ABSTAIN"
  | "PENDING"
  | "PREDICTED";

export interface StatusCounterSummary {
  HIT: number;
  MISS: number;
  OBSERVED: number;
  ABSTAIN: number;
  PENDING: number;
  PREDICTED: number;
  total: number;
  scored: number;
  accuracy: number | null;
}

export function summarizeStatusCounts(
  classified: ReadonlyArray<{ status: PredictionStatusLabel }>,
): StatusCounterSummary {
  const counts: StatusCounterSummary = {
    HIT: 0,
    MISS: 0,
    OBSERVED: 0,
    ABSTAIN: 0,
    PENDING: 0,
    PREDICTED: 0,
    total: classified.length,
    scored: 0,
    accuracy: null,
  };
  for (const item of classified) counts[item.status]++;
  counts.scored = counts.HIT + counts.MISS;
  counts.accuracy = counts.scored > 0 ? counts.HIT / counts.scored : null;
  return counts;
}

export const MODEL_SHORT_NAMES: Record<string, string> = {
  wingo_30s_size_v1: "Markov Blend v1",
  wingo_30s_size_v2: "Markov Calibrated v2",
  wingo_30s_size_lut_agree_v0: "Frozen Context LUT",
  wingo_30s_size_lut_rolling_v0: "Rolling Context LUT",
  wingo_30s_size_accuracy_champion: "Accuracy Champion",
  wingo_30s_size_bayesian_order_mixture_v0: "Bayesian Order Mixture",
};

export function classifyModelConfigStatus(rawStatus: string | null | undefined): {
  label: string;
  tone: StatusTone;
  description: string;
} {
  const key = (rawStatus ?? "").trim().toLowerCase();
  switch (key) {
    case "baseline":
      return {
        label: "BASELINE",
        tone: "predicted",
        description: "Preserved baseline configuration (paper research only)",
      };
    case "hourly_live_baseline":
      return {
        label: "HOURLY BASELINE",
        tone: "predicted",
        description: "Preserved hourly baseline configuration (paper research only)",
      };
    case "research_only":
      return {
        label: "RESEARCH ONLY",
        tone: "observed",
        description: "Research-only model configuration",
      };
    case "research_shadow_candidate":
      return {
        label: "SHADOW CANDIDATE",
        tone: "observed",
        description: "Research shadow candidate configuration",
      };
    case "research_champion":
      return {
        label: "RESEARCH CHAMPION",
        tone: "running",
        description: "Research champion configuration (paper research only)",
      };
    case "active":
    case "running":
      return {
        label: "ACTIVE",
        tone: "running",
        description: "Active model configuration",
      };
    case "paused":
      return {
        label: "PAUSED",
        tone: "paused",
        description: "Paused model configuration",
      };
    case "stopped":
    case "disabled":
      return {
        label: "STOPPED",
        tone: "miss",
        description: "Stopped model configuration",
      };
    default:
      return {
        label: key ? key.replace(/_/g, " ").toUpperCase() : "UNSPECIFIED",
        tone: "abstain",
        description: `Stored configuration status: ${rawStatus || "none"}`,
      };
  }
}

export function classifyPaperRuntimeStatus(paper: {
  issued: number;
  processed: number;
  pending: number;
  observed: number;
}): { label: string; tone: StatusTone } {
  if (paper.pending > 0) return { label: "PENDING", tone: "pending" };
  if (paper.processed > 0) return { label: "ACTIVE", tone: "running" };
  if (paper.observed > 0) return { label: "OBSERVED", tone: "observed" };
  return { label: "IDLE", tone: "abstain" };
}

export function classifyPredictionStatus(
  p: PredictionEvidence,
  matchedDraws?: Record<string, MatchedDrawOutcome>,
): {
  status: PredictionStatusLabel;
  tone: StatusTone;
  actualNumber: number | null;
  actualSize: string | null;
  actualColor: string | null;
} {
  const matched = matchedDraws?.[p.period_number];
  const rawNumber = matched?.result_number ?? p.actual_number ?? null;
  const actualNumber =
    typeof rawNumber === "number" && Number.isInteger(rawNumber) && rawNumber >= 0 && rawNumber <= 9
      ? rawNumber
      : null;
  const canonicalSize = actualNumber !== null ? (actualNumber >= 5 ? "big" : "small") : null;
  const actualSize = canonicalSize ?? matched?.size ?? p.actual_size ?? null;
  const actualColor = matched?.color ?? null;
  const isAbstain = p.abstained || (p.predicted_size !== "big" && p.predicted_size !== "small");

  if (p.resolved_at_utc) {
    if (isAbstain) {
      // Original Python lifecycle (OBSERVE period -> actual_number (actual_size)):
      // abstained periods whose authoritative draw arrived and was ingested are OBSERVED.
      if (actualSize) {
        return { status: "OBSERVED", tone: "observed", actualNumber, actualSize, actualColor };
      }
      return { status: "ABSTAIN", tone: "abstain", actualNumber, actualSize, actualColor };
    }
    const resolvedHit =
      p.hit !== null ? p.hit : actualSize ? p.predicted_size === actualSize : null;
    if (resolvedHit === true) {
      return { status: "HIT", tone: "running", actualNumber, actualSize, actualColor };
    }
    if (resolvedHit === false) {
      return { status: "MISS", tone: "miss", actualNumber, actualSize, actualColor };
    }
    return { status: "PENDING", tone: "pending", actualNumber, actualSize, actualColor };
  }

  if (isAbstain) {
    if (actualSize) {
      return { status: "OBSERVED", tone: "observed", actualNumber, actualSize, actualColor };
    }
    return { status: "ABSTAIN", tone: "abstain", actualNumber, actualSize, actualColor };
  }
  if (actualSize) {
    // Unresolved directional pick whose draw exists in `draws` awaits DB resolution; never label OBSERVED.
    return { status: "PENDING", tone: "pending", actualNumber, actualSize, actualColor };
  }
  return { status: "PREDICTED", tone: "predicted", actualNumber, actualSize, actualColor };
}

// Presentation only: original models and their persisted cumulative snapshots are untouched.
export function paperStatusData(
  predictions: PredictionEvidence[],
  modelId?: string,
  matchedDraws?: Record<string, MatchedDrawOutcome>,
  options?: PaperStatusOptions,
) {
  const runMode: PaperTrackScope = options?.runMode ?? "paper_auto";
  const windowScope: EvaluationWindowScope = options?.window ?? "all";
  const boundary = options?.boundary ?? FRESH_EVALUATION_BOUNDARY;
  const seen = new Set<string>();
  const issued = predictions
    .filter((p) => {
      if (p.run_mode !== runMode) return false;
      if (modelId && p.model_id !== modelId) return false;
      if (windowScope === "fresh" && !isInFreshEvaluationWindow(p, boundary)) return false;
      if (windowScope === "previous" && isInFreshEvaluationWindow(p, boundary)) return false;
      return true;
    })
    .sort((a, b) => a.issued_at_utc.localeCompare(b.issued_at_utc) || a.id.localeCompare(b.id))
    .filter((p) => {
      const key = `${p.model_id}:${p.period_number}`;
      if (seen.has(key)) return false;
      seen.add(key);
      const period = parseWinGoPeriod(p.period_number);
      return Boolean(
        period &&
        p.data_through_period &&
        p.data_through_period < p.period_number &&
        Date.parse(p.issued_at_utc) < period.endTimeMs,
      );
    });
  const resolved = prepareEvidence(issued).rows;
  const classifiedIssued = issued.map((p) => classifyPredictionStatus(p, matchedDraws));
  const statusCounts = summarizeStatusCounts(classifiedIssued);
  const hits = resolved.filter((p) => !p.abstained && p.hit === true).length;
  const misses = resolved.filter((p) => !p.abstained && p.hit === false).length;
  const abstains = resolved.filter((p) => p.abstained).length;
  const observed = statusCounts.OBSERVED;
  const abstainPending = statusCounts.ABSTAIN;
  const predicted = statusCounts.PREDICTED;
  const pendingOnly = statusCounts.PENDING;
  const pending = issued.filter((p) => !p.resolved_at_utc).length;
  const streakSummary = analyzeStreaks(resolved);
  // Start at the latest issued period; pending/invalid/abstained evidence breaks the streak.
  const sequence = [...issued].sort((a, b) => b.period_number.localeCompare(a.period_number));
  const latest = sequence[0];
  const eligibleIds = new Set(resolved.map((p) => p.id));
  let streak = 0;
  let lastTime: number | null = null;
  if (modelId && latest && eligibleIds.has(latest.id) && !latest.abstained && latest.hit !== null) {
    for (const p of sequence) {
      const time = parseWinGoPeriod(p.period_number)?.endTimeMs;
      if (
        time === undefined ||
        !eligibleIds.has(p.id) ||
        p.abstained ||
        p.hit !== latest.hit ||
        (lastTime !== null && lastTime - time !== 30000)
      )
        break;
      streak++;
      lastTime = time;
    }
  }
  const updatedAt =
    issued
      .flatMap((p) => [p.issued_at_utc, ...(p.resolved_at_utc ? [p.resolved_at_utc] : [])])
      .sort()
      .at(-1) ?? null;
  const latestMatched = latest ? classifyPredictionStatus(latest, matchedDraws) : null;
  const lastPrediction = latest
    ? {
        period_number: latest.period_number,
        predicted_size: latest.predicted_size ?? null,
        actual_size: latestMatched?.actualSize ?? null,
        actual_number: latestMatched?.actualNumber ?? null,
        status: latestMatched?.status ?? "PENDING",
        tone: latestMatched?.tone ?? ("pending" as StatusTone),
      }
    : null;
  return {
    ...countMetrics(hits, hits + misses, abstains),
    processed: resolved.length,
    observed,
    abstainPending,
    pendingOnly,
    predicted,
    pending,
    statusCounts,
    issued: issued.length,
    streak: streak ? `${streak} ${latest?.hit ? "HIT" : "MISS"}` : null,
    streakHit: latest?.hit ?? null,
    maxHitStreak: streakSummary.longestCorrect,
    maxMissStreak: streakSummary.longestIncorrect,
    lastPrediction,
    updatedAt,
  };
}

export function deriveNextPaperConsensus(
  predictions: PredictionEvidence[],
  targetPeriod?: string | null,
) {
  const paperRows = predictions.filter((p) => p.run_mode === "paper_auto");
  if (!paperRows.length) {
    return {
      period: targetPeriod ?? null,
      signal: null as "big" | "small" | null,
      agreeing: 0,
      active: 0,
      totalModels: 0,
      pending: false,
    };
  }
  const latestPeriod =
    targetPeriod && paperRows.some((p) => p.period_number === targetPeriod)
      ? targetPeriod
      : [...paperRows].sort((a, b) => b.period_number.localeCompare(a.period_number))[0]!
          .period_number;
  const perModel = new Map<string, PredictionEvidence>();
  for (const p of paperRows) {
    if (p.period_number !== latestPeriod) continue;
    if (!perModel.has(p.model_id)) perModel.set(p.model_id, p);
  }
  const group = [...perModel.values()];
  const bigVotes = group.filter((p) => !p.abstained && p.predicted_size === "big").length;
  const smallVotes = group.filter((p) => !p.abstained && p.predicted_size === "small").length;
  const active = bigVotes + smallVotes;
  let signal: "big" | "small" | null = null;
  let agreeing = 0;
  if (bigVotes > smallVotes) {
    signal = "big";
    agreeing = bigVotes;
  } else if (smallVotes > bigVotes) {
    signal = "small";
    agreeing = smallVotes;
  } else if (bigVotes > 0 && bigVotes === smallVotes) {
    signal = null;
    agreeing = bigVotes;
  }
  return {
    period: latestPeriod,
    signal,
    agreeing,
    active,
    totalModels: group.length,
    pending: group.some((p) => !p.resolved_at_utc),
  };
}

export interface PredictionHistoryFilters {
  modelId: string;
  track: string;
  status: string;
  date: string;
  epoch?: EvaluationWindowScope;
}

export function filterPredictionHistory(
  predictions: PredictionEvidence[],
  matchedDraws: Record<string, MatchedDrawOutcome> | undefined,
  filters: PredictionHistoryFilters,
) {
  const epoch: EvaluationWindowScope = filters.epoch ?? "all";
  return [...predictions]
    .sort(
      (a, b) =>
        b.period_number.localeCompare(a.period_number) ||
        b.issued_at_utc.localeCompare(a.issued_at_utc),
    )
    .map((p) => ({
      prediction: p,
      classified: classifyPredictionStatus(p, matchedDraws),
      datePkt: pktDate(p.issued_at_utc),
    }))
    .filter(({ prediction, classified, datePkt }) => {
      if (filters.modelId !== "all" && prediction.model_id !== filters.modelId) return false;
      if (
        filters.track === "historical" &&
        (prediction.run_mode === "paper_auto" || prediction.run_mode === "paper_rolling_exp")
      )
        return false;
      if (
        filters.track !== "all" &&
        filters.track !== "historical" &&
        prediction.run_mode !== filters.track
      )
        return false;
      if (filters.status !== "all" && classified.status !== filters.status) return false;
      if (filters.date && datePkt !== filters.date) return false;
      if (epoch === "fresh" && !isInFreshEvaluationWindow(prediction)) return false;
      if (epoch === "previous" && isInFreshEvaluationWindow(prediction)) return false;
      return true;
    });
}