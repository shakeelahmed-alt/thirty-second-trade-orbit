import { parseWinGoPeriod } from "@/lib/live-ingestion";
import {
  detectPeriodGap,
  nextPeriodNumber,
  predictWithModel,
  validateAccuracyChampionState,
  validateBayesianState,
  type ModelRecord,
} from "@/lib/models/engine";
import type { DrawRow, SizeLabel } from "@/lib/models/types";

export const PAPER_AUTO_RUN_MODE = "paper_auto" as const;
export const RESEARCH_CORRECTION_VERSION = "rolling-cal-v1.2" as const;
export const RESEARCH_CORRECTION_BASE_COMMIT = "233c82d" as const;
// Confirmed production LUT parity cutover boundary (period 20261126100051887).
export const RESEARCH_CORRECTION_DEPLOYED_AT_UTC = "2026-11-26T15:43:00.930Z" as const;

// Authoritative fresh prospective paper evaluation boundary (historical gap recovery stopped).
export const FRESH_EVALUATION_EPOCH_ID = "fresh-prospective-v1" as const;
export const FRESH_EVALUATION_START_PERIOD = "20261126100052215" as const;
export const FRESH_EVALUATION_START_UTC = "2026-11-26T18:27:00.000Z" as const;

export interface EvaluationBoundary {
  epochId: string;
  startPeriod: string;
  startUtc: string;
}

export const FRESH_EVALUATION_BOUNDARY: EvaluationBoundary = {
  epochId: FRESH_EVALUATION_EPOCH_ID,
  startPeriod: FRESH_EVALUATION_START_PERIOD,
  startUtc: FRESH_EVALUATION_START_UTC,
};

/**
 * Strict boundary membership check separating fresh prospective evaluation
 * from preserved pre-boundary records without deleting or concealing history.
 */
export function isInFreshEvaluationWindow(
  record: { period_number: string; issued_at_utc?: string | null },
  boundary: Pick<EvaluationBoundary, "startPeriod" | "startUtc"> = FRESH_EVALUATION_BOUNDARY,
): boolean {
  if (record.period_number < boundary.startPeriod) return false;
  if (record.issued_at_utc) {
    const issuedMs = Date.parse(record.issued_at_utc);
    const boundaryMs = Date.parse(boundary.startUtc);
    if (Number.isFinite(issuedMs) && Number.isFinite(boundaryMs) && issuedMs < boundaryMs) {
      return false;
    }
  }
  return true;
}

export function partitionByEvaluationWindow<
  T extends { period_number: string; issued_at_utc?: string | null },
>(
  rows: T[],
  boundary: Pick<EvaluationBoundary, "startPeriod" | "startUtc"> = FRESH_EVALUATION_BOUNDARY,
): { fresh: T[]; previous: T[] } {
  const fresh: T[] = [];
  const previous: T[] = [];
  for (const row of rows) {
    if (isInFreshEvaluationWindow(row, boundary)) fresh.push(row);
    else previous.push(row);
  }
  return { fresh, previous };
}

export type AutomatedPaperRunMode = typeof PAPER_AUTO_RUN_MODE | "paper_rolling_exp";

export interface ProspectivePredictionRow {
  prediction_id: string;
  model_id: string;
  run_mode: AutomatedPaperRunMode;
  period_number: string;
  issued_at_utc: string;
  predicted_size: SizeLabel | null;
  candidate_size: SizeLabel | null;
  abstained: boolean;
  edge: number | null;
  confidence: number | null;
  p_big: number | null;
  p_small: number | null;
  agreement: number | null;
  votes: number | null;
  rule: string | null;
  details_json: unknown;
  data_through_period: string;
  actual_number: null;
  actual_size: null;
  hit: null;
  resolved_at_utc: null;
}

export interface ProspectiveBuildResult {
  targetPeriod: string | null;
  dataThroughPeriod: string | null;
  contiguousLength: number;
  rows: ProspectivePredictionRow[];
  skippedModels: { model_id: string; reason: string }[];
  skippedReason: string | null;
}

/**
 * Extracts only the unbroken contiguous suffix of chronologically sorted draws.
 * Stops at any period break so models never bridge across historical or live gaps.
 */
export function extractContiguousTail(sortedDraws: DrawRow[]): DrawRow[] {
  if (sortedDraws.length <= 1) return sortedDraws;
  let startIndex = sortedDraws.length - 1;
  while (startIndex > 0) {
    const prev = sortedDraws[startIndex - 1];
    const curr = sortedDraws[startIndex];
    if (!prev || !curr) break;
    if (detectPeriodGap(prev.period_number, curr.period_number).hasGap) break;
    startIndex--;
  }
  return sortedDraws.slice(startIndex);
}

export function minimumContiguousDrawsForModel(model: ModelRecord): number {
  switch (model.family) {
    case "bayesian_mixture": {
      const state = validateBayesianState(model.state_json, model.model_id);
      return Math.max(1, Math.trunc(Number(state.max_order)));
    }
    case "accuracy_champion": {
      const state = validateAccuracyChampionState(model.state_json, model.model_id);
      return Math.max(1, ...state.members.map((m) => Math.trunc(Number(m.order))));
    }
    case "lut_frozen":
    case "lut_rolling":
    case "markov_v1":
    case "markov_v2":
      return 3;
  }
}

export function buildPaperPredictionId(modelId: string, targetPeriod: string): string {
  return `${PAPER_AUTO_RUN_MODE}:${modelId}:${targetPeriod}`;
}

export function buildRunModePredictionId(
  runMode: AutomatedPaperRunMode,
  modelId: string,
  targetPeriod: string,
): string {
  return `${runMode}:${modelId}:${targetPeriod}`;
}

/**
 * Generates strictly prospective, read-only paper predictions for the next period.
 * Enforces pre-outcome wall-clock timing (nowMs < target endTimeMs) and unbroken
 * contiguous context without mutating any original model state or configuration.
 */
export function buildProspectivePaperPredictions(params: {
  models: ModelRecord[];
  sortedDraws: DrawRow[];
  nowMs: number;
  runMode?: AutomatedPaperRunMode;
}): ProspectiveBuildResult {
  const runMode: AutomatedPaperRunMode = params.runMode ?? PAPER_AUTO_RUN_MODE;
  const contiguous = extractContiguousTail(params.sortedDraws);
  const latestDraw = contiguous[contiguous.length - 1];
  if (!latestDraw) {
    return {
      targetPeriod: null,
      dataThroughPeriod: null,
      contiguousLength: 0,
      rows: [],
      skippedModels: [],
      skippedReason: "no_draws_available",
    };
  }

  const targetPeriod = nextPeriodNumber(latestDraw.period_number);
  const parsedTarget = parseWinGoPeriod(targetPeriod);
  if (!parsedTarget) {
    return {
      targetPeriod,
      dataThroughPeriod: latestDraw.period_number,
      contiguousLength: contiguous.length,
      rows: [],
      skippedModels: [],
      skippedReason: "invalid_target_period",
    };
  }

  // Strict pre-outcome guard: refuse issuance once the target period has closed.
  if (params.nowMs >= parsedTarget.endTimeMs) {
    return {
      targetPeriod,
      dataThroughPeriod: latestDraw.period_number,
      contiguousLength: contiguous.length,
      rows: [],
      skippedModels: [],
      skippedReason: "target_period_already_closed",
    };
  }

  const issuedAtIso = new Date(params.nowMs).toISOString();
  const rows: ProspectivePredictionRow[] = [];
  const skippedModels: { model_id: string; reason: string }[] = [];

  for (const model of params.models) {
    const required = minimumContiguousDrawsForModel(model);
    if (contiguous.length < required) {
      skippedModels.push({
        model_id: model.model_id,
        reason: `needs_${required}_contiguous_draws_have_${contiguous.length}`,
      });
      continue;
    }
    const sig = predictWithModel(model, contiguous);
    const detailsJson =
      sig.details && typeof sig.details === "object" && !Array.isArray(sig.details)
        ? {
            ...(sig.details as Record<string, unknown>),
            correction_version: RESEARCH_CORRECTION_VERSION,
            correction_deployed_at_utc: RESEARCH_CORRECTION_DEPLOYED_AT_UTC,
            evaluation_epoch: FRESH_EVALUATION_EPOCH_ID,
            evaluation_start_period: FRESH_EVALUATION_START_PERIOD,
            evaluation_start_utc: FRESH_EVALUATION_START_UTC,
          }
        : sig.details;
    rows.push({
      prediction_id: buildRunModePredictionId(runMode, model.model_id, targetPeriod),
      model_id: model.model_id,
      run_mode: runMode,
      period_number: sig.period_number,
      issued_at_utc: issuedAtIso,
      predicted_size: sig.predicted_size,
      candidate_size: sig.candidate_size,
      abstained: sig.abstained,
      edge: sig.edge,
      confidence: sig.confidence,
      p_big: sig.p_big,
      p_small: sig.p_small,
      agreement: sig.agreement,
      votes: sig.votes,
      rule: sig.rule,
      details_json: detailsJson,
      data_through_period: sig.data_through_period,
      actual_number: null,
      actual_size: null,
      hit: null,
      resolved_at_utc: null,
    });
  }

  return {
    targetPeriod,
    dataThroughPeriod: latestDraw.period_number,
    contiguousLength: contiguous.length,
    rows,
    skippedModels,
    skippedReason: null,
  };
}

export function computePendingResolution(
  pending: { period_number?: string; predicted_size: string | null; abstained: boolean },
  draw: { period_number?: string; result_number: number; size: SizeLabel },
  resolvedAtIso: string,
) {
  if (!Number.isInteger(draw.result_number) || draw.result_number < 0 || draw.result_number > 9) {
    throw new Error(`Invalid draw result_number: ${draw.result_number}`);
  }
  const canonicalSize: SizeLabel = draw.result_number >= 5 ? "big" : "small";
  if (draw.size !== canonicalSize) {
    throw new Error(
      `Draw size mismatch for digit ${draw.result_number}: expected ${canonicalSize}, got ${draw.size}`,
    );
  }
  if (pending.period_number && draw.period_number && pending.period_number !== draw.period_number) {
    throw new Error(
      `Period mismatch during resolution: prediction ${pending.period_number} vs draw ${draw.period_number}`,
    );
  }
  const periodNumber = pending.period_number ?? draw.period_number;
  if (periodNumber) {
    const parsed = parseWinGoPeriod(periodNumber);
    const resolvedMs = Date.parse(resolvedAtIso);
    if (!parsed || !Number.isFinite(resolvedMs) || resolvedMs < parsed.endTimeMs) {
      throw new Error(
        `Cannot resolve period ${periodNumber} before its closing boundary (${resolvedAtIso})`,
      );
    }
  }
  const isAbstain = pending.abstained || !pending.predicted_size;
  if (!isAbstain && pending.predicted_size !== "big" && pending.predicted_size !== "small") {
    throw new Error(
      `Invalid predicted_size for non-abstained prediction: ${pending.predicted_size}`,
    );
  }
  const hit = isAbstain ? null : pending.predicted_size === canonicalSize;
  return {
    actual_number: draw.result_number,
    actual_size: canonicalSize,
    hit,
    resolved_at_utc: resolvedAtIso,
  };
}