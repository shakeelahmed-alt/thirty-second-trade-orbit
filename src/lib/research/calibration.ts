import type { PredictionEvidence } from "./metrics";

export type ScoreKind =
  | "predicted_probability"
  | "calibrated_probability"
  | "posterior_probability"
  | "vote_agreement"
  | "heuristic_min_frequency";

export interface ModelProbabilitySpec {
  modelId: string;
  probabilistic: boolean;
  calibrationEligible: boolean;
  scoreKind: ScoreKind;
  scoreLabel: string;
  ineligibleReason: string | null;
}

export const MODEL_PROBABILITY_SPECS: Record<string, ModelProbabilitySpec> = {
  wingo_30s_size_v1: {
    modelId: "wingo_30s_size_v1",
    probabilistic: true,
    calibrationEligible: true,
    scoreKind: "predicted_probability",
    scoreLabel: "Markov blend P(side)",
    ineligibleReason: null,
  },
  wingo_30s_size_v2: {
    modelId: "wingo_30s_size_v2",
    probabilistic: true,
    calibrationEligible: true,
    scoreKind: "calibrated_probability",
    scoreLabel: "Calibrated P(side)",
    ineligibleReason: null,
  },
  wingo_30s_size_bayesian_order_mixture_v0: {
    modelId: "wingo_30s_size_bayesian_order_mixture_v0",
    probabilistic: true,
    calibrationEligible: true,
    scoreKind: "posterior_probability",
    scoreLabel: "Posterior P(side)",
    ineligibleReason: null,
  },
  wingo_30s_size_accuracy_champion: {
    modelId: "wingo_30s_size_accuracy_champion",
    probabilistic: false,
    calibrationEligible: false,
    scoreKind: "vote_agreement",
    scoreLabel: "Vote agreement (non-probabilistic)",
    ineligibleReason: "non_probabilistic_vote_ensemble",
  },
  wingo_30s_size_lut_agree_v0: {
    modelId: "wingo_30s_size_lut_agree_v0",
    probabilistic: false,
    calibrationEligible: false,
    scoreKind: "heuristic_min_frequency",
    scoreLabel: "Min-table frequency (non-probabilistic)",
    ineligibleReason: "non_probabilistic_lut_agreement_heuristic",
  },
  wingo_30s_size_lut_rolling_v0: {
    modelId: "wingo_30s_size_lut_rolling_v0",
    probabilistic: false,
    calibrationEligible: false,
    scoreKind: "heuristic_min_frequency",
    scoreLabel: "Min-table frequency (non-probabilistic)",
    ineligibleReason: "non_probabilistic_lut_agreement_heuristic",
  },
};

export function getModelProbabilitySpec(modelId: string): ModelProbabilitySpec {
  return (
    MODEL_PROBABILITY_SPECS[modelId] ?? {
      modelId,
      probabilistic: false,
      calibrationEligible: false,
      scoreKind: "heuristic_min_frequency",
      scoreLabel: "Unverified score type",
      ineligibleReason: "unregistered_model_probability_spec",
    }
  );
}

export function isCalibrationEligibleModel(modelId: string): boolean {
  return getModelProbabilitySpec(modelId).calibrationEligible;
}

export interface FormattedPredictionScore {
  kind: ScoreKind;
  isProbability: boolean;
  probability: number | null;
  display: string;
  detail: string;
}

export function isValidProbabilityPair(
  pBig: number | null | undefined,
  pSmall: number | null | undefined,
): pBig is number {
  if (typeof pBig !== "number" || !Number.isFinite(pBig) || pBig < 0 || pBig > 1) return false;
  if (pSmall !== null && pSmall !== undefined) {
    if (typeof pSmall !== "number" || !Number.isFinite(pSmall) || pSmall < 0 || pSmall > 1) {
      return false;
    }
    if (Math.abs(pBig + pSmall - 1) > 1e-4) return false;
  }
  return true;
}

/**
 * Extracts a truthful, semantically labeled display score for any historical or live prediction.
 * Never presents Accuracy Champion's 5/5 vote ratio as 100% probability, never presents
 * Bayesian's legacy |edge| confidence (~0.01) as P(win), and marks LUT min-table scores explicitly.
 */
export function formatPredictionScore(
  row: Pick<
    PredictionEvidence,
    "model_id" | "abstained" | "predicted_size" | "confidence" | "p_big" | "p_small" | "edge" | "agreement" | "votes"
  >,
): FormattedPredictionScore {
  const spec = getModelProbabilitySpec(row.model_id);

  if (spec.scoreKind === "vote_agreement") {
    const hasVotes =
      typeof row.agreement === "number" &&
      typeof row.votes === "number" &&
      row.votes > 0;
    return {
      kind: "vote_agreement",
      isProbability: false,
      probability: null,
      display: hasVotes ? `${row.agreement}/${row.votes} votes` : "Vote only",
      detail: "Non-probabilistic ensemble vote agreement",
    };
  }

  if (spec.scoreKind === "heuristic_min_frequency") {
    if (row.abstained) {
      return {
        kind: "heuristic_min_frequency",
        isProbability: false,
        probability: null,
        display: "Disagree (N/A)",
        detail: "Component tables disagreed; no joint probability",
      };
    }
    const raw = typeof row.confidence === "number" && Number.isFinite(row.confidence) ? row.confidence : null;
    return {
      kind: "heuristic_min_frequency",
      isProbability: false,
      probability: null,
      display: raw !== null ? `Min-tbl ${(raw * 100).toFixed(2)}%` : "N/A",
      detail: "Conservative minimum component table frequency (not a calibrated probability)",
    };
  }

  // Probabilistic models: strictly derive predicted-side probability from p_big / p_small (or 0.5 + |edge|).
  let pBig: number | null = null;
  if (isValidProbabilityPair(row.p_big, row.p_small)) {
    pBig = row.p_big;
  } else if (
    spec.scoreKind === "posterior_probability" &&
    typeof row.edge === "number" &&
    Number.isFinite(row.edge) &&
    Math.abs(row.edge) <= 0.5
  ) {
    pBig = Math.min(1, Math.max(0, 0.5 + row.edge));
  }

  if (pBig !== null) {
    const pPick =
      row.predicted_size === "big"
        ? pBig
        : row.predicted_size === "small"
          ? 1 - pBig
          : Math.max(pBig, 1 - pBig);
    return {
      kind: spec.scoreKind,
      isProbability: true,
      probability: pPick,
      display: `${(pPick * 100).toFixed(2)}%`,
      detail: `${spec.scoreLabel} (P(big)=${(pBig * 100).toFixed(2)}%)`,
    };
  }

  return {
    kind: spec.scoreKind,
    isProbability: false,
    probability: null,
    display: "N/A",
    detail: "No valid binary probability recorded",
  };
}

export interface CalibrationBin {
  binIndex: number;
  low: number;
  high: number;
  count: number;
  meanPredicted: number;
  empiricalRate: number;
}

export interface ModelCalibrationMetrics {
  modelId: string;
  eligible: boolean;
  ineligibleReason: string | null;
  scoreKind: ScoreKind;
  scoreLabel: string;
  nProbabilistic: number;
  nActiveProbabilistic: number;
  brierScore: number | null;
  logLoss: number | null;
  ece: number | null;
  activeMeanPredictedWinProb: number | null;
  activeEmpiricalWinRate: number | null;
  bins: CalibrationBin[];
}

/**
 * Computes proper binary probability calibration metrics (Brier score, log loss, 10-bin ECE)
 * strictly from validated p_big probabilities on calibration-eligible probabilistic models.
 * Non-probabilistic models (Accuracy Champion vote ensemble, Frozen/Rolling LUT agreement gates)
 * explicitly return null metrics instead of scoring vote ratios or heuristic bounds as probabilities.
 */
export function computeCalibrationMetrics(
  rows: PredictionEvidence[],
  modelId: string,
  numBins = 10,
): ModelCalibrationMetrics {
  const spec = getModelProbabilitySpec(modelId);
  if (!spec.calibrationEligible) {
    return {
      modelId,
      eligible: false,
      ineligibleReason: spec.ineligibleReason,
      scoreKind: spec.scoreKind,
      scoreLabel: spec.scoreLabel,
      nProbabilistic: 0,
      nActiveProbabilistic: 0,
      brierScore: null,
      logLoss: null,
      ece: null,
      activeMeanPredictedWinProb: null,
      activeEmpiricalWinRate: null,
      bins: [],
    };
  }

  const binBuckets = Array.from({ length: numBins }, (_, i) => ({
    binIndex: i,
    low: i / numBins,
    high: (i + 1) / numBins,
    count: 0,
    sumP: 0,
    sumY: 0,
  }));

  let nProb = 0;
  let brierSum = 0;
  let logLossSum = 0;
  let nActive = 0;
  let activeProbSum = 0;
  let activeHitSum = 0;

  for (const row of rows) {
    if (row.model_id !== modelId) continue;
    if (row.actual_size !== "big" && row.actual_size !== "small") continue;
    if (!isValidProbabilityPair(row.p_big, row.p_small)) continue;

    const pRaw = row.p_big;
    const pClip = Math.min(1 - 1e-12, Math.max(1e-12, pRaw));
    const y = row.actual_size === "big" ? 1 : 0;

    brierSum += (pRaw - y) * (pRaw - y);
    logLossSum += -(y * Math.log(pClip) + (1 - y) * Math.log(1 - pClip));
    nProb++;

    const binIdx = Math.min(numBins - 1, Math.max(0, Math.floor(pRaw * numBins)));
    const bucket = binBuckets[binIdx];
    if (bucket) {
      bucket.count++;
      bucket.sumP += pRaw;
      bucket.sumY += y;
    }

    if (!row.abstained && (row.predicted_size === "big" || row.predicted_size === "small") && row.hit !== null) {
      const pPick = row.predicted_size === "big" ? pRaw : 1 - pRaw;
      activeProbSum += pPick;
      activeHitSum += row.hit ? 1 : 0;
      nActive++;
    }
  }

  const populatedBins: CalibrationBin[] = [];
  let ece = 0;
  for (const b of binBuckets) {
    if (b.count === 0) continue;
    const meanPredicted = b.sumP / b.count;
    const empiricalRate = b.sumY / b.count;
    ece += (b.count / nProb) * Math.abs(meanPredicted - empiricalRate);
    populatedBins.push({
      binIndex: b.binIndex,
      low: b.low,
      high: b.high,
      count: b.count,
      meanPredicted,
      empiricalRate,
    });
  }

  return {
    modelId,
    eligible: true,
    ineligibleReason: null,
    scoreKind: spec.scoreKind,
    scoreLabel: spec.scoreLabel,
    nProbabilistic: nProb,
    nActiveProbabilistic: nActive,
    brierScore: nProb > 0 ? brierSum / nProb : null,
    logLoss: nProb > 0 ? logLossSum / nProb : null,
    ece: nProb > 0 ? ece : null,
    activeMeanPredictedWinProb: nActive > 0 ? activeProbSum / nActive : null,
    activeEmpiricalWinRate: nActive > 0 ? activeHitSum / nActive : null,
    bins: populatedBins,
  };
}