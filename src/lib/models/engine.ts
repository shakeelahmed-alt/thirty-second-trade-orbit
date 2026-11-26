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
  if (/^\d{8}10005\d{4}$/.test(lastPeriod)) {
    const y = Number(lastPeriod.slice(0, 4));
    const m = Number(lastPeriod.slice(4, 6));
    const d = Number(lastPeriod.slice(6, 8));
    const seq = Number(lastPeriod.slice(13, 17));
    if (seq >= 1 && seq < 2880) {
      return `${lastPeriod.slice(0, 13)}${String(seq + 1).padStart(4, "0")}`;
    }
    if (seq === 2880) {
      const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
      const yyyy = nextDay.getUTCFullYear();
      const mm = String(nextDay.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(nextDay.getUTCDate()).padStart(2, "0");
      return `${yyyy}${mm}${dd}100050001`;
    }
  }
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

function toWinGoSlotIndex(period: string): number | null {
  if (!/^\d{8}10005\d{4}$/.test(period)) return null;
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(4, 6));
  const d = Number(period.slice(6, 8));
  const seq = Number(period.slice(13, 17));
  if (seq < 1 || seq > 2880) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) return null;
  return Math.floor(dt.getTime() / 86_400_000) * 2880 + (seq - 1);
}

/**
 * Checks whether incomingPeriod immediately follows previousPeriod.
 * WinGo 30s period numbers format: YYYYMMDD10005XXXX (2880 slots/day UTC).
 * Only a true midnight rollover (day D slot 2880 -> day D+1 slot 0001) has 0 missing periods;
 * multi-day breaks report the exact missing period count so online states never corrupt across gaps.
 */
export function detectPeriodGap(previousPeriod: string | null, incomingPeriod: string): PeriodGapInfo {
  if (!previousPeriod) return { hasGap: false, missingCount: 0, isDailyRollover: false };
  const prevSlot = toWinGoSlotIndex(previousPeriod);
  const currSlot = toWinGoSlotIndex(incomingPeriod);
  if (prevSlot !== null && currSlot !== null) {
    if (currSlot <= prevSlot) return { hasGap: false, missingCount: 0, isDailyRollover: false };
    const slotDiff = currSlot - prevSlot;
    const dateChanged = previousPeriod.slice(0, 8) !== incomingPeriod.slice(0, 8);
    if (slotDiff === 1) {
      return { hasGap: false, missingCount: 0, isDailyRollover: dateChanged };
    }
    return { hasGap: true, missingCount: slotDiff - 1, isDailyRollover: false };
  }
  try {
    const prev = BigInt(previousPeriod);
    const curr = BigInt(incomingPeriod);
    if (curr <= prev) return { hasGap: false, missingCount: 0, isDailyRollover: false };
    const diff = curr - prev;
    if (diff === 1n) return { hasGap: false, missingCount: 0, isDailyRollover: false };
    return { hasGap: true, missingCount: Number(diff - 1n), isDailyRollover: false };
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
        // Store predicted-side posterior probability (0.5 + |edge|), never raw |edge|, as confidence.
        confidence: Math.max(res.p_big, res.p_small),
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
        // Non-probabilistic 5-member vote ensemble: report agreement/votes, never a fake 100% probability.
        confidence: null,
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
        // Non-probabilistic LUT agreement gate: min-table heuristic when agreeing, never synthesized p_big/p_small.
        edge: res.abstained ? null : res.confidence - 0.5,
        confidence: res.abstained ? null : res.confidence,
        p_big: null,
        p_small: null,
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