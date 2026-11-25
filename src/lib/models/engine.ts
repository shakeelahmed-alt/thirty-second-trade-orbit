import { predictAccuracyChampion } from "./accuracy-champion";
import { predictBayesian } from "./bayesian";
import { predictLut, type LutFamily } from "./lut";
import { predictMarkov } from "./markov";
import {
  ModelValidationError,
  type AccuracyChampionState,
  type BayesianMixtureState,
  type DrawRow,
  type LutStatePayload,
  type MarkovConfig,
  type ModelFamily,
  type ModelSignal,
} from "./types";

export interface ModelRecord {
  model_id: string;
  display_name: string;
  family: ModelFamily;
  status: string;
  online_update: boolean;
  config_json: Record<string, unknown>;
  state_json: unknown;
  watermark_period: string | null;
  n_rolling_updates: number;
  cumulative_hits: number;
  cumulative_bets: number;
  cumulative_abstains: number;
}

export function nextPeriodNumber(lastPeriod: string): string {
  try {
    return (BigInt(lastPeriod) + 1n).toString();
  } catch {
    return String(Number(lastPeriod) + 1);
  }
}

export interface PeriodGapInfo {
  hasGap: boolean;
  missingCount: number;
  isDailyRollover: boolean;
}

/**
 * Checks whether incomingPeriod immediately follows previousPeriod.
 * WinGo 30s period numbers format: YYYYMMDD10005XXXX; midnight rolls over date prefix.
 */
export function detectPeriodGap(previousPeriod: string | null, incomingPeriod: string): PeriodGapInfo {
  if (!previousPeriod) return { hasGap: false, missingCount: 0, isDailyRollover: false };
  try {
    const prev = BigInt(previousPeriod);
    const curr = BigInt(incomingPeriod);
    if (curr <= prev) return { hasGap: false, missingCount: 0, isDailyRollover: false };
    const diff = curr - prev;
    if (diff === 1n) return { hasGap: false, missingCount: 0, isDailyRollover: false };
    const isDailyRollover =
      previousPeriod.length >= 8 &&
      incomingPeriod.length >= 8 &&
      previousPeriod.slice(0, 8) !== incomingPeriod.slice(0, 8);
    return {
      hasGap: !isDailyRollover,
      missingCount: isDailyRollover ? 0 : Number(diff - 1n),
      isDailyRollover,
    };
  } catch {
    return { hasGap: true, missingCount: -1, isDailyRollover: false };
  }
}

const VALID_LUT_FAMILIES = new Set<LutFamily>([
  "digit2",
  "size2",
  "size3",
  "color2",
  "agree_d2_s3",
  "agree_d2_s3_c2",
]);

export function validateBayesianState(raw: unknown, modelId: string): BayesianMixtureState {
  if (!raw || typeof raw !== "object") {
    throw new ModelValidationError(`Missing trained state_json for Bayesian model '${modelId}'.`);
  }
  const s = raw as Partial<BayesianMixtureState>;
  if (
    typeof s.max_order !== "number" ||
    !Number.isInteger(s.max_order) ||
    s.max_order < 1 ||
    typeof s.alpha !== "number" ||
    !Number.isFinite(s.alpha) ||
    typeof s.tau !== "number" ||
    !Number.isFinite(s.tau) ||
    typeof s.minimum_edge !== "number" ||
    !Number.isFinite(s.minimum_edge) ||
    !Array.isArray(s.tables) ||
    s.tables.length <= s.max_order
  ) {
    throw new ModelValidationError(`Malformed Bayesian trained state for model '${modelId}'.`);
  }
  return s as BayesianMixtureState;
}

export function validateAccuracyChampionState(raw: unknown, modelId: string): AccuracyChampionState {
  if (!raw || typeof raw !== "object") {
    throw new ModelValidationError(`Missing trained state_json for Accuracy Champion model '${modelId}'.`);
  }
  const s = raw as Partial<AccuracyChampionState>;
  if (
    !Array.isArray(s.members) ||
    s.members.length === 0 ||
    !s.tables ||
    typeof s.tables !== "object" ||
    typeof s.fallback !== "number"
  ) {
    throw new ModelValidationError(`Malformed Accuracy Champion trained state for model '${modelId}'.`);
  }
  for (const m of s.members) {
    if (!m || !m.name || (m.family !== "size" && m.family !== "digit") || !Number.isInteger(m.order) || m.order < 1) {
      throw new ModelValidationError(`Invalid Accuracy Champion member specification in '${modelId}'.`);
    }
    if (!(m.name in s.tables)) {
      throw new ModelValidationError(`Missing lookup table for member '${m.name}' in '${modelId}'.`);
    }
  }
  return s as AccuracyChampionState;
}

export function validateLutPayload(raw: unknown, modelId: string): LutStatePayload {
  if (!raw || typeof raw !== "object") {
    throw new ModelValidationError(`Missing trained state_json for LUT model '${modelId}'.`);
  }
  const p = raw as Partial<LutStatePayload>;
  if (
    !p.tables ||
    typeof p.tables !== "object" ||
    !p.tables.digit2 ||
    !p.tables.size2 ||
    !p.tables.size3 ||
    !p.tables.color2
  ) {
    throw new ModelValidationError(`Malformed LUT tables payload for model '${modelId}'.`);
  }
  return p as LutStatePayload;
}

export function validateMarkovConfig(raw: unknown, modelId: string): MarkovConfig {
  if (!raw || typeof raw !== "object") {
    throw new ModelValidationError(`Missing config_json for Markov model '${modelId}'.`);
  }
  const c = raw as Partial<MarkovConfig>;
  if (c.train_window_draws !== undefined && (!Number.isFinite(Number(c.train_window_draws)) || Number(c.train_window_draws) < 3)) {
    throw new ModelValidationError(`Invalid train_window_draws in Markov config for '${modelId}'.`);
  }
  return { ...c, model_id: c.model_id ?? modelId } as MarkovConfig;
}

/**
 * Runs any of the 6 migrated prediction models on chronologically sorted draws (oldest -> newest).
 * Explicitly validates required trained states and rejects missing/malformed configurations
 * instead of silently falling back to an unrelated model.
 */
export function predictWithModel(model: ModelRecord, sortedDraws: DrawRow[]): ModelSignal {
  const lastPeriod = sortedDraws[sortedDraws.length - 1]?.period_number ?? "0";
  const targetPeriod = nextPeriodNumber(lastPeriod);
  const numbers = sortedDraws.map((d) => d.result_number);

  switch (model.family) {
    case "bayesian_mixture": {
      const state = validateBayesianState(model.state_json, model.model_id);
      const res = predictBayesian(state, numbers);
      return {
        model_id: model.model_id,
        display_name: model.display_name,
        family: model.family,
        period_number: targetPeriod,
        data_through_period: lastPeriod,
        predicted_size: res.abstained ? null : res.pick,
        candidate_size: res.pick,
        abstained: res.abstained,
        edge: res.edge,
        confidence: res.confidence,
        p_big: res.p_big,
        p_small: res.p_small,
        agreement: null,
        votes: null,
        rule: res.rule,
        details: res.details,
      };
    }

    case "accuracy_champion": {
      const state = validateAccuracyChampionState(model.state_json, model.model_id);
      const res = predictAccuracyChampion(state, numbers);
      return {
        model_id: model.model_id,
        display_name: model.display_name,
        family: model.family,
        period_number: targetPeriod,
        data_through_period: lastPeriod,
        predicted_size: res.abstained ? null : res.pick,
        candidate_size: res.pick,
        abstained: res.abstained,
        edge: null,
        confidence: res.confidence,
        p_big: null,
        p_small: null,
        agreement: res.agreement,
        votes: res.votes,
        rule: res.rule,
        details: res.details,
      };
    }

    case "lut_rolling":
    case "lut_frozen": {
      const payload = validateLutPayload(model.state_json, model.model_id);
      const familyRaw = (model.config_json["family"] as string | undefined) ?? "agree_d2_s3_c2";
      if (!VALID_LUT_FAMILIES.has(familyRaw as LutFamily)) {
        throw new ModelValidationError(`Invalid LUT family '${familyRaw}' on model '${model.model_id}'.`);
      }
      const res = predictLut(payload.tables, sortedDraws, familyRaw as LutFamily);
      return {
        model_id: model.model_id,
        display_name: model.display_name,
        family: model.family,
        period_number: targetPeriod,
        data_through_period: lastPeriod,
        predicted_size: res.abstained ? null : res.pick,
        candidate_size: res.candidate,
        abstained: res.abstained,
        edge: res.confidence - 0.5,
        confidence: res.confidence,
        p_big: res.candidate === "big" ? res.confidence : 1 - res.confidence,
        p_small: res.candidate === "small" ? res.confidence : 1 - res.confidence,
        agreement: null,
        votes: null,
        rule: res.rule,
        details: res.details,
      };
    }

    case "markov_v1":
    case "markov_v2": {
      const cfg = validateMarkovConfig(model.config_json, model.model_id);
      const res = predictMarkov(numbers, cfg);
      return {
        model_id: model.model_id,
        display_name: model.display_name,
        family: model.family,
        period_number: targetPeriod,
        data_through_period: lastPeriod,
        predicted_size: res.abstained ? null : res.pick,
        candidate_size: res.candidate,
        abstained: res.abstained,
        edge: res.probs.big - 0.5,
        confidence: res.confidence,
        p_big: res.probs.big,
        p_small: res.probs.small,
        agreement: null,
        votes: null,
        rule: res.rule,
        details: { probs: res.probs },
      };
    }

    default:
      throw new ModelValidationError(`Unsupported model family: ${String(model.family)}`);
  }
}