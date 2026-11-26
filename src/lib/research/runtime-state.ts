import { updateAccuracyChampionState } from "@/lib/models/accuracy-champion";
import { updateBayesianState } from "@/lib/models/bayesian";
import {
  detectPeriodGap,
  predictWithModel,
  validateAccuracyChampionState,
  validateBayesianState,
  validateLutPayload,
  type ModelRecord,
} from "@/lib/models/engine";
import { updateLutState } from "@/lib/models/lut";
import { wilsonConfidenceInterval } from "@/lib/models/markov";
import {
  ModelValidationError,
  type AccuracyChampionState,
  type BayesianMixtureState,
  type DrawRow,
  type LutStatePayload,
  type ModelSignal,
} from "@/lib/models/types";
import { isCalibrationEligibleModel } from "./calibration";
import { extractContiguousTail, minimumContiguousDrawsForModel } from "./paper-eval";

export const PAPER_ROLLING_EXP_RUN_MODE = "paper_rolling_exp" as const;
export const ONLINE_RESEARCH_MODEL_IDS = [
  "wingo_30s_size_accuracy_champion",
  "wingo_30s_size_bayesian_order_mixture_v0",
  "wingo_30s_size_lut_rolling_v0",
] as const;

export type OnlineResearchModelId = (typeof ONLINE_RESEARCH_MODEL_IDS)[number];
export type OnlineResearchFamily = "accuracy_champion" | "bayesian_mixture" | "lut_rolling";
export type ResearchStateMode = "frozen_baseline" | "rolling_experimental";
export type RuntimeStatePayload = AccuracyChampionState | BayesianMixtureState | LutStatePayload;

export interface GapBoundaryRecord {
  from_period: string;
  to_period: string;
  missing_count: number;
}

export interface ExperimentalRuntimeState {
  schema_version: 1;
  state_mode: "rolling_experimental";
  run_mode: typeof PAPER_ROLLING_EXP_RUN_MODE;
  model_id: OnlineResearchModelId;
  family: OnlineResearchFamily;
  baseline_watermark_period: string | null;
  baseline_updates_count: number;
  runtime_watermark_period: string | null;
  experimental_updates_count: number;
  gap_halts_count: number;
  duplicate_skips_count: number;
  last_gap_boundary: GapBoundaryRecord | null;
  state_json: RuntimeStatePayload;
}

export type AdvanceStatus =
  | "updated"
  | "duplicate_or_stale"
  | "gap_halted"
  | "insufficient_context";

export interface AdvanceRuntimeResult {
  runtime: ExperimentalRuntimeState;
  status: AdvanceStatus;
  missingCount: number;
}

export interface OfflineArmMetrics {
  stateMode: ResearchStateMode;
  runMode: "paper_auto" | typeof PAPER_ROLLING_EXP_RUN_MODE;
  evaluated: number;
  activeBets: number;
  hits: number;
  misses: number;
  abstains: number;
  accuracy: number | null;
  coverage: number | null;
  ci: { low: number; high: number } | null;
  calibrationEligible: boolean;
  brierScore: number | null;
  logLoss: number | null;
  ece: number | null;
}

export interface OfflineComparisonResult {
  modelId: OnlineResearchModelId;
  family: OnlineResearchFamily;
  segmentsEvaluated: number;
  gapBoundariesSkipped: number;
  inSampleDrawsSkipped: number;
  divergentPredictions: number;
  divergentActiveDecisions: number;
  frozen: OfflineArmMetrics;
  rolling: OfflineArmMetrics;
  finalRuntimeState: ExperimentalRuntimeState;
}

const ONLINE_MODEL_SET = new Set<string>(ONLINE_RESEARCH_MODEL_IDS);

export function isOnlineResearchModelId(modelId: string): modelId is OnlineResearchModelId {
  return ONLINE_MODEL_SET.has(modelId);
}

export function buildExperimentalPredictionId(modelId: string, targetPeriod: string): string {
  return `${PAPER_ROLLING_EXP_RUN_MODE}:${modelId}:${targetPeriod}`;
}

function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function validateOnlinePayload(family: OnlineResearchFamily, raw: unknown, modelId: string): RuntimeStatePayload {
  if (family === "accuracy_champion") return validateAccuracyChampionState(raw, modelId);
  if (family === "bayesian_mixture") return validateBayesianState(raw, modelId);
  return validateLutPayload(raw, modelId);
}

export function createIsolatedRuntimeState(baseline: ModelRecord): ExperimentalRuntimeState {
  if (!isOnlineResearchModelId(baseline.model_id) || !baseline.online_update) {
    throw new ModelValidationError(
      `Model '${baseline.model_id}' is not eligible for isolated experimental online updates.`,
    );
  }
  if (
    baseline.family !== "accuracy_champion" &&
    baseline.family !== "bayesian_mixture" &&
    baseline.family !== "lut_rolling"
  ) {
    throw new ModelValidationError(`Unsupported online model family '${baseline.family}'.`);
  }

  const cloned = deepCloneJson(validateOnlinePayload(baseline.family, baseline.state_json, baseline.model_id));
  let baselineWatermark = baseline.watermark_period;
  let baselineUpdates = Number(baseline.n_rolling_updates ?? 0);

  if (baseline.family === "lut_rolling") {
    const lut = cloned as LutStatePayload;
    baselineWatermark = lut.meta?.last_period ?? baselineWatermark;
    const metaUpdates = lut.meta?.["n_updates"];
    baselineUpdates =
      typeof metaUpdates === "number" && Number.isFinite(metaUpdates)
        ? metaUpdates
        : Number(lut.meta?.n_rolling_updates ?? baselineUpdates);
  } else {
    const rolling = cloned as AccuracyChampionState | BayesianMixtureState;
    baselineWatermark = rolling.last_period || baselineWatermark;
    baselineUpdates = Number(rolling.n_rolling_updates ?? baselineUpdates);
  }

  return {
    schema_version: 1,
    state_mode: "rolling_experimental",
    run_mode: PAPER_ROLLING_EXP_RUN_MODE,
    model_id: baseline.model_id,
    family: baseline.family,
    baseline_watermark_period: baselineWatermark ?? null,
    baseline_updates_count: baselineUpdates,
    runtime_watermark_period: baselineWatermark ?? null,
    experimental_updates_count: 0,
    gap_halts_count: 0,
    duplicate_skips_count: 0,
    last_gap_boundary: null,
    state_json: cloned,
  };
}

export function asExperimentalModelRecord(
  baseline: ModelRecord,
  runtime: ExperimentalRuntimeState,
): ModelRecord {
  if (baseline.model_id !== runtime.model_id) {
    throw new ModelValidationError(
      `Runtime state model '${runtime.model_id}' does not match baseline '${baseline.model_id}'.`,
    );
  }
  return {
    ...baseline,
    state_json: runtime.state_json,
    watermark_period: runtime.runtime_watermark_period,
    n_rolling_updates: runtime.baseline_updates_count + runtime.experimental_updates_count,
  };
}

export function advanceExperimentalRuntimeState(
  runtime: ExperimentalRuntimeState,
  precedingDraws: DrawRow[],
  resolvedDraw: DrawRow,
): AdvanceRuntimeResult {
  const resolvedPeriod = BigInt(resolvedDraw.period_number);
  if (
    runtime.runtime_watermark_period &&
    resolvedPeriod <= BigInt(runtime.runtime_watermark_period)
  ) {
    return {
      runtime: { ...runtime, duplicate_skips_count: runtime.duplicate_skips_count + 1 },
      status: "duplicate_or_stale",
      missingCount: 0,
    };
  }

  const contiguous = extractContiguousTail(precedingDraws);
  const lastPreceding = contiguous[contiguous.length - 1];
  if (!lastPreceding) {
    return { runtime, status: "insufficient_context", missingCount: 0 };
  }
  if (resolvedPeriod <= BigInt(lastPreceding.period_number)) {
    return {
      runtime: { ...runtime, duplicate_skips_count: runtime.duplicate_skips_count + 1 },
      status: "duplicate_or_stale",
      missingCount: 0,
    };
  }

  const gap = detectPeriodGap(lastPreceding.period_number, resolvedDraw.period_number);
  if (gap.hasGap) {
    return {
      runtime: {
        ...runtime,
        gap_halts_count: runtime.gap_halts_count + 1,
        last_gap_boundary: {
          from_period: lastPreceding.period_number,
          to_period: resolvedDraw.period_number,
          missing_count: gap.missingCount,
        },
      },
      status: "gap_halted",
      missingCount: gap.missingCount,
    };
  }

  const requiredContext =
    runtime.family === "accuracy_champion"
      ? 13
      : runtime.family === "bayesian_mixture"
        ? Math.max(1, Math.trunc(Number((runtime.state_json as BayesianMixtureState).max_order)))
        : 3;
  if (contiguous.length < requiredContext) {
    return { runtime, status: "insufficient_context", missingCount: 0 };
  }

  const precedingNumbers = contiguous.map((d) => d.result_number);
  let nextState: RuntimeStatePayload;
  if (runtime.family === "accuracy_champion") {
    nextState = updateAccuracyChampionState(
      runtime.state_json as AccuracyChampionState,
      precedingNumbers,
      resolvedDraw,
    );
  } else if (runtime.family === "bayesian_mixture") {
    nextState = updateBayesianState(
      runtime.state_json as BayesianMixtureState,
      precedingNumbers,
      resolvedDraw,
    );
  } else {
    nextState = updateLutState(runtime.state_json as LutStatePayload, contiguous, resolvedDraw);
  }

  if (nextState === runtime.state_json) {
    return {
      runtime: { ...runtime, duplicate_skips_count: runtime.duplicate_skips_count + 1 },
      status: "duplicate_or_stale",
      missingCount: 0,
    };
  }

  return {
    runtime: {
      ...runtime,
      runtime_watermark_period: resolvedDraw.period_number,
      experimental_updates_count: runtime.experimental_updates_count + 1,
      state_json: nextState,
    },
    status: "updated",
    missingCount: 0,
  };
}

export function serializeRuntimeState(runtime: ExperimentalRuntimeState): string {
  return JSON.stringify(runtime);
}

export function deserializeRuntimeState(raw: string): ExperimentalRuntimeState {
  const parsed = JSON.parse(raw) as Partial<ExperimentalRuntimeState>;
  if (
    parsed.schema_version !== 1 ||
    parsed.state_mode !== "rolling_experimental" ||
    parsed.run_mode !== PAPER_ROLLING_EXP_RUN_MODE ||
    !parsed.model_id ||
    !isOnlineResearchModelId(parsed.model_id) ||
    (parsed.family !== "accuracy_champion" &&
      parsed.family !== "bayesian_mixture" &&
      parsed.family !== "lut_rolling")
  ) {
    throw new ModelValidationError("Invalid serialized experimental runtime state.");
  }
  const validated = validateOnlinePayload(parsed.family, parsed.state_json, parsed.model_id);
  return {
    schema_version: 1,
    state_mode: "rolling_experimental",
    run_mode: PAPER_ROLLING_EXP_RUN_MODE,
    model_id: parsed.model_id,
    family: parsed.family,
    baseline_watermark_period: parsed.baseline_watermark_period ?? null,
    baseline_updates_count: Number(parsed.baseline_updates_count ?? 0),
    runtime_watermark_period: parsed.runtime_watermark_period ?? null,
    experimental_updates_count: Number(parsed.experimental_updates_count ?? 0),
    gap_halts_count: Number(parsed.gap_halts_count ?? 0),
    duplicate_skips_count: Number(parsed.duplicate_skips_count ?? 0),
    last_gap_boundary: parsed.last_gap_boundary ?? null,
    state_json: validated,
  };
}

export interface PersistedRuntimeStateRow {
  model_id: string;
  family: string;
  state_mode: string;
  run_mode: string;
  schema_version: number;
  baseline_watermark_period: string | null;
  baseline_updates_count: number;
  runtime_watermark_period: string | null;
  experimental_updates_count: number;
  gap_halts_count: number;
  duplicate_skips_count: number;
  last_gap_boundary: unknown;
  state_json: unknown;
}

export function hydrateRuntimeStateRow(row: PersistedRuntimeStateRow): ExperimentalRuntimeState {
  return deserializeRuntimeState(
    JSON.stringify({
      schema_version: row.schema_version,
      state_mode: row.state_mode,
      run_mode: row.run_mode,
      model_id: row.model_id,
      family: row.family,
      baseline_watermark_period: row.baseline_watermark_period,
      baseline_updates_count: row.baseline_updates_count,
      runtime_watermark_period: row.runtime_watermark_period,
      experimental_updates_count: row.experimental_updates_count,
      gap_halts_count: row.gap_halts_count,
      duplicate_skips_count: row.duplicate_skips_count,
      last_gap_boundary: (row.last_gap_boundary ?? null) as GapBoundaryRecord | null,
      state_json: row.state_json,
    }),
  );
}

export interface BatchAdvanceRuntimeResult {
  runtime: ExperimentalRuntimeState;
  updatedCount: number;
  gapBoundariesRecorded: number;
  changed: boolean;
}

/**
 * Advances an isolated experimental runtime state chronologically across stored draws strictly
 * beyond its current runtime watermark. Never bridges missing period gaps: splits into unbroken
 * contiguous segments and records any gap boundary observed since the prior watermark.
 */
export function advanceRuntimeStateOverDraws(
  initialRuntime: ExperimentalRuntimeState,
  chronologicalDraws: DrawRow[],
): BatchAdvanceRuntimeResult {
  const segments = splitContiguousSegments(chronologicalDraws);
  let runtime = initialRuntime;
  let updatedCount = 0;
  let gapBoundariesRecorded = 0;
  let changed = false;

  const requiredContext =
    runtime.family === "accuracy_champion"
      ? 13
      : runtime.family === "bayesian_mixture"
        ? Math.max(1, Math.trunc(Number((runtime.state_json as BayesianMixtureState).max_order)))
        : 3;

  for (const segment of segments) {
    if (segment.length === 0) continue;
    const segStart = segment[0]!;
    const segEnd = segment[segment.length - 1]!;
    if (
      runtime.runtime_watermark_period &&
      BigInt(segEnd.period_number) <= BigInt(runtime.runtime_watermark_period)
    ) {
      continue;
    }

    // Record gap between persisted watermark and the start of a newer contiguous segment once.
    if (
      runtime.runtime_watermark_period &&
      BigInt(segStart.period_number) > BigInt(runtime.runtime_watermark_period)
    ) {
      const gap = detectPeriodGap(runtime.runtime_watermark_period, segStart.period_number);
      const alreadyRecorded =
        runtime.last_gap_boundary?.from_period === runtime.runtime_watermark_period &&
        runtime.last_gap_boundary?.to_period === segStart.period_number;
      if (gap.hasGap && !alreadyRecorded) {
        runtime = {
          ...runtime,
          gap_halts_count: runtime.gap_halts_count + 1,
          last_gap_boundary: {
            from_period: runtime.runtime_watermark_period,
            to_period: segStart.period_number,
            missing_count: gap.missingCount,
          },
        };
        gapBoundariesRecorded++;
        changed = true;
      }
    }

    for (let i = requiredContext; i < segment.length; i++) {
      const resolved = segment[i];
      if (!resolved) continue;
      if (
        runtime.runtime_watermark_period &&
        BigInt(resolved.period_number) <= BigInt(runtime.runtime_watermark_period)
      ) {
        continue;
      }
      const preceding = segment.slice(0, i);
      const step = advanceExperimentalRuntimeState(runtime, preceding, resolved);
      if (step.status === "updated") {
        runtime = step.runtime;
        updatedCount++;
        changed = true;
      } else if (step.status === "gap_halted") {
        runtime = step.runtime;
        gapBoundariesRecorded++;
        changed = true;
      }
    }
  }

  return { runtime, updatedCount, gapBoundariesRecorded, changed };
}

export function splitContiguousSegments(chronologicalDraws: DrawRow[]): DrawRow[][] {
  const segments: DrawRow[][] = [];
  let current: DrawRow[] = [];
  for (const draw of chronologicalDraws) {
    const prev = current[current.length - 1];
    if (!prev) {
      current = [draw];
      continue;
    }
    if (BigInt(draw.period_number) <= BigInt(prev.period_number)) {
      continue;
    }
    if (detectPeriodGap(prev.period_number, draw.period_number).hasGap) {
      segments.push(current);
      current = [draw];
      continue;
    }
    current.push(draw);
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function createScoreAccumulator(
  stateMode: ResearchStateMode,
  runMode: "paper_auto" | typeof PAPER_ROLLING_EXP_RUN_MODE,
  calibrationEligible: boolean,
) {
  let evaluated = 0;
  let activeBets = 0;
  let hits = 0;
  let abstains = 0;
  let probCount = 0;
  let brierSum = 0;
  let logLossSum = 0;
  const bins = Array.from({ length: 10 }, () => ({ count: 0, sumP: 0, sumY: 0 }));

  return {
    record(signal: ModelSignal, actualSize: "big" | "small") {
      evaluated++;
      const y = actualSize === "big" ? 1 : 0;
      if (calibrationEligible && signal.p_big !== null && Number.isFinite(signal.p_big)) {
        const p = Math.min(1 - 1e-12, Math.max(1e-12, signal.p_big));
        brierSum += (signal.p_big - y) * (signal.p_big - y);
        logLossSum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
        const idx = Math.min(9, Math.max(0, Math.floor(signal.p_big * 10)));
        const bucket = bins[idx];
        if (bucket) {
          bucket.count++;
          bucket.sumP += signal.p_big;
          bucket.sumY += y;
        }
        probCount++;
      }
      if (signal.abstained || !signal.predicted_size) {
        abstains++;
      } else {
        activeBets++;
        if (signal.predicted_size === actualSize) hits++;
      }
    },
    finish(): OfflineArmMetrics {
      let ece = 0;
      if (calibrationEligible && probCount > 0) {
        for (const b of bins) {
          if (b.count > 0) {
            ece += (b.count / probCount) * Math.abs(b.sumP / b.count - b.sumY / b.count);
          }
        }
      }
      return {
        stateMode,
        runMode,
        evaluated,
        activeBets,
        hits,
        misses: activeBets - hits,
        abstains,
        accuracy: activeBets > 0 ? hits / activeBets : null,
        coverage: evaluated > 0 ? activeBets / evaluated : null,
        ci: activeBets > 0 ? wilsonConfidenceInterval(hits, activeBets) : null,
        calibrationEligible,
        brierScore: calibrationEligible && probCount > 0 ? brierSum / probCount : null,
        logLoss: calibrationEligible && probCount > 0 ? logLossSum / probCount : null,
        ece: calibrationEligible && probCount > 0 ? ece : null,
      };
    },
  };
}

/**
 * Controlled offline side-by-side comparison of immutable baseline vs isolated rolling state.
 * Splits strictly at period gaps (zero fabricated transitions) and updates rolling state
 * strictly after evaluating each draw (zero look-ahead leakage).
 */
export function evaluateFrozenVsRollingOffline(
  baselineModel: ModelRecord,
  chronologicalDraws: DrawRow[],
): OfflineComparisonResult {
  let runtime = createIsolatedRuntimeState(baselineModel);
  const baselineWatermark = runtime.baseline_watermark_period
    ? BigInt(runtime.baseline_watermark_period)
    : null;
  const required = minimumContiguousDrawsForModel(baselineModel);
  const segments = splitContiguousSegments(chronologicalDraws);
  const calEligible = isCalibrationEligibleModel(baselineModel.model_id);
  const frozenAcc = createScoreAccumulator("frozen_baseline", "paper_auto", calEligible);
  const rollingAcc = createScoreAccumulator("rolling_experimental", PAPER_ROLLING_EXP_RUN_MODE, calEligible);
  let inSampleDrawsSkipped = 0;
  let divergentPredictions = 0;
  let divergentActiveDecisions = 0;

  for (const segment of segments) {
    for (let i = required; i < segment.length; i++) {
      const preceding = segment.slice(0, i);
      const resolved = segment[i];
      if (!resolved) continue;
      if (baselineWatermark !== null && BigInt(resolved.period_number) <= baselineWatermark) {
        inSampleDrawsSkipped++;
        continue;
      }
      const frozenSig = predictWithModel(baselineModel, preceding);
      const rollingSig = predictWithModel(asExperimentalModelRecord(baselineModel, runtime), preceding);

      frozenAcc.record(frozenSig, resolved.size);
      rollingAcc.record(rollingSig, resolved.size);

      if (
        frozenSig.predicted_size !== rollingSig.predicted_size ||
        frozenSig.abstained !== rollingSig.abstained
      ) {
        divergentPredictions++;
        if (!frozenSig.abstained || !rollingSig.abstained) divergentActiveDecisions++;
      }

      const advanced = advanceExperimentalRuntimeState(runtime, preceding, resolved);
      runtime = advanced.runtime;
    }
  }

  return {
    modelId: runtime.model_id,
    family: runtime.family,
    segmentsEvaluated: segments.length,
    gapBoundariesSkipped: Math.max(0, segments.length - 1),
    inSampleDrawsSkipped,
    divergentPredictions,
    divergentActiveDecisions,
    frozen: frozenAcc.finish(),
    rolling: rollingAcc.finish(),
    finalRuntimeState: runtime,
  };
}