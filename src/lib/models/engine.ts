import { predictAccuracyChampion } from "./accuracy-champion";
import { predictBayesian } from "./bayesian";
import { predictLut, type LutFamily } from "./lut";
import { predictMarkov } from "./markov";
import type {
  AccuracyChampionState,
  BayesianMixtureState,
  DrawRow,
  LutStatePayload,
  MarkovConfig,
  ModelFamily,
  ModelSignal,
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

/**
 * Runs any of the 6 migrated prediction models on chronologically sorted draws (oldest -> newest).
 */
export function predictWithModel(model: ModelRecord, sortedDraws: DrawRow[]): ModelSignal {
  const lastPeriod = sortedDraws[sortedDraws.length - 1]?.period_number ?? "0";
  const targetPeriod = nextPeriodNumber(lastPeriod);
  const numbers = sortedDraws.map((d) => d.result_number);

  if (model.family === "bayesian_mixture" && model.state_json) {
    const res = predictBayesian(model.state_json as BayesianMixtureState, numbers);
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

  if (model.family === "accuracy_champion" && model.state_json) {
    const res = predictAccuracyChampion(model.state_json as AccuracyChampionState, numbers);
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

  if ((model.family === "lut_rolling" || model.family === "lut_frozen") && model.state_json) {
    const payload = model.state_json as LutStatePayload;
    const family = (model.config_json["family"] as LutFamily | undefined) ?? "agree_d2_s3_c2";
    const res = predictLut(payload.tables, sortedDraws, family);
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

  // Markov v1 / v2
  const cfg = model.config_json as unknown as MarkovConfig;
  const win = Math.trunc(cfg.train_window_draws ?? 1000);
  const res = predictMarkov(numbers.slice(-win), cfg);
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