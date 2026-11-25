import type { MarkovConfig, SizeLabel } from "./types";
import { sizeOf } from "./types";

export interface MarkovPrediction {
  pick: SizeLabel | null;
  candidate: SizeLabel;
  confidence: number;
  probs: { big: number; small: number };
  rule: string;
  abstained: boolean;
}

function rollingBigRate(labels: SizeLabel[], window: number): number {
  const chunk = window > 0 ? labels.slice(-window) : labels;
  if (chunk.length === 0) return 0.5;
  let big = 0;
  for (const x of chunk) if (x === "big") big++;
  return big / chunk.length;
}

function buildMarkovBinary(order: number, labels: SizeLabel[]) {
  const trans = new Map<string, { big: number; small: number }>();
  for (let i = order; i < labels.length; i++) {
    const key = labels.slice(i - order, i).join(",");
    const entry = trans.get(key) ?? { big: 0, small: 0 };
    const lab = labels[i]!;
    entry[lab] += 1;
    trans.set(key, entry);
  }
  return trans;
}

function distMarkovBin(
  trans: Map<string, { big: number; small: number }>,
  context: SizeLabel[],
  alpha = 1.0,
) {
  const entry = trans.get(context.join(","));
  const big = alpha + (entry?.big ?? 0);
  const small = alpha + (entry?.small ?? 0);
  const t = big + small;
  return { big: big / t, small: small / t };
}

function distRecency(labels: SizeLabel[], window = 100) {
  let big = 0.01;
  let small = 0.01;
  const chunk = labels.slice(-window);
  const len = chunk.length;
  for (let i = 0; i < len; i++) {
    const lab = chunk[len - 1 - i]!;
    const weight = ((len - i) / len) ** 1.35;
    if (lab === "big") big += weight;
    else small += weight;
  }
  const t = big + small;
  return { big: big / t, small: small / t };
}

function distNumPrior(nums: number[]) {
  const priors = new Map<number, { big: number; small: number }>();
  for (let i = 0; i < nums.length - 1; i++) {
    const cur = nums[i]!;
    const nextSize = nums[i + 1]! >= 5 ? "big" : "small";
    const entry = priors.get(cur) ?? { big: 0, small: 0 };
    entry[nextSize] += 1;
    priors.set(cur, entry);
  }
  const last = nums[nums.length - 1] ?? 0;
  const d = priors.get(last) ?? { big: 1, small: 1 };
  const t = d.big + d.small + 2;
  return { big: (d.big + 1) / t, small: (d.small + 1) / t };
}

/**
 * Exact port of scripts/_model.py::predict_size
 */
export function predictMarkov(historyNums: number[], cfg: MarkovConfig): MarkovPrediction {
  if (historyNums.length < 3) {
    return {
      pick: null,
      candidate: "big",
      confidence: 0.5,
      probs: { big: 0.5, small: 0.5 },
      rule: "warm",
      abstained: true,
    };
  }
  const labels = historyNums.map(sizeOf);
  const feats = cfg.features ?? {};
  const m1W = feats.markov_size_order_1?.weight ?? 0.3;
  const m2W = feats.markov_size_order_2?.weight ?? 0.45;
  const recW = feats.recency_size_window?.weight ?? 0.18;
  const recWin = feats.recency_size_window?.window ?? 120;
  const numW = feats.digit_to_next_size?.weight ?? 0.07;

  const m1 = buildMarkovBinary(1, labels);
  const m2 = buildMarkovBinary(2, labels);
  const p2 = labels.length >= 2 ? distMarkovBin(m2, labels.slice(-2)) : null;
  const p1 = distMarkovBin(m1, labels.slice(-1));
  const pr = distRecency(labels, recWin);
  const pn = distNumPrior(historyNums);

  let big = 0;
  let small = 0;
  for (const [p, w] of [
    [p2, m2W],
    [p1, m1W],
    [pr, recW],
    [pn, numW],
  ] as const) {
    if (!p) continue;
    big += p.big * w;
    small += p.small * w;
  }
  let s = big + small;
  let out = { big: big / s, small: small / s };
  let rule = "markov_blend";

  if (cfg.calibration) {
    const cal = cfg.calibration;
    const win = Math.trunc(cal.rolling_big_window ?? 400);
    const shrink = Number(cal.shrink_toward_base_rate ?? 0.4);
    const base = rollingBigRate(labels, win);
    const blended = {
      big: (1 - shrink) * out.big + shrink * base,
      small: (1 - shrink) * out.small + shrink * (1 - base),
    };
    if (cal.symmetrize_extreme_bias) {
      const thr = Number(cal.bias_pull_threshold ?? 0.12);
      if (blended.big > base + thr) {
        const pull = Math.min(1, (blended.big - (base + thr)) / 0.25);
        blended.big -= pull * 0.08;
        blended.small = 1 - blended.big;
      } else if (blended.small > 1 - base + thr) {
        const pull = Math.min(1, (blended.small - (1 - base + thr)) / 0.25);
        blended.small -= pull * 0.08;
        blended.big = 1 - blended.small;
      }
    }
    s = blended.big + blended.small;
    out = { big: blended.big / s, small: blended.small / s };
    rule = "markov_calibrated";
  }

  const conf = Math.max(out.big, out.small);
  let pick: SizeLabel = out.big >= out.small ? "big" : "small";

  if (cfg.abstain?.enabled) {
    const minEdge = Number(cfg.abstain.min_edge ?? 0.06);
    if (conf < 0.5 + minEdge) {
      return {
        pick: null,
        candidate: pick,
        confidence: conf,
        probs: out,
        rule: "abstain_low_edge",
        abstained: true,
      };
    }
  }

  if (feats.streak_assist?.enabled && conf < 0.54 && labels.length >= 2) {
    if (labels[labels.length - 1] === labels[labels.length - 2]) {
      pick = labels[labels.length - 1]!;
      rule = "streak_assist";
    }
  }

  return { pick, candidate: pick, confidence: conf, probs: out, rule, abstained: false };
}

/** Complementary error function approximation (Abramowitz & Stegun 7.1.26) */
function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? ans : 2 - ans;
}

export function binomPValueTwoSided(hits: number, n: number, p = 0.5): number {
  if (n <= 0) return 1;
  const sd = Math.sqrt(n * p * (1 - p));
  if (sd === 0) return 1;
  const z = Math.abs(hits - n * p) / sd;
  return Math.min(1, Math.max(0, erfcApprox(z / Math.SQRT2)));
}

export interface WalkForwardSummary {
  n_oos: number;
  n_played: number;
  abstained: number;
  hits: number;
  accuracy: number | null;
  coverage: number;
  brier: number;
  p_value_vs_coin: number;
  edge_claim: boolean;
}

/** Exact port of scripts/walk_forward.py rolling evaluation */
export function runMarkovWalkForward(
  numbers: number[],
  cfg: MarkovConfig,
  oosSteps: number,
): WalkForwardSummary {
  const window = Math.trunc(cfg.train_window_draws ?? 1000);
  const effectiveWindow = Math.min(window, Math.max(100, numbers.length - 50));
  const startI = Math.max(effectiveWindow, numbers.length - oosSteps);
  let n = 0;
  let played = 0;
  let abstained = 0;
  let hits = 0;
  let brierSum = 0;

  for (let i = startI; i < numbers.length; i++) {
    const hist = numbers.slice(i - effectiveWindow, i);
    const res = predictMarkov(hist, cfg);
    const actual = sizeOf(numbers[i]!);
    const y = actual === "big" ? 1 : 0;
    n++;
    brierSum += (res.probs.big - y) ** 2;
    if (res.abstained || !res.pick) {
      abstained++;
      continue;
    }
    played++;
    if (res.pick === actual) hits++;
  }

  const accuracy = played > 0 ? hits / played : null;
  const coverage = n > 0 ? played / n : 0;
  const pVal = binomPValueTwoSided(hits, played, 0.5);
  return {
    n_oos: n,
    n_played: played,
    abstained,
    hits,
    accuracy,
    coverage,
    brier: n > 0 ? brierSum / n : 0,
    p_value_vs_coin: pVal,
    edge_claim: Boolean(accuracy !== null && accuracy > 0.5 && pVal < 0.05 && played >= 50),
  };
}

export interface StopGateResult {
  stop: boolean;
  kind: "early_win" | "kill" | null;
  reason: string | null;
}

/** Exact port of scripts/hourly_supervisor.py::should_stop_after_result */
export function evaluateStopGate(
  n: number,
  hits: number,
  opts = {
    minSamples: 15,
    stopBelowPct: 48,
    winAt5Pct: 100,
    winAt10Pct: 80,
    winAfter10Pct: 70,
    winAfter15Pct: 65,
    winAfter25Pct: 60,
    killAt5Pct: 20,
    killAt10Pct: 40,
  },
): StopGateResult {
  if (n <= 0) return { stop: false, kind: null, reason: null };
  const pct = (100 * hits) / n;
  if (n === 5 && pct >= opts.winAt5Pct) {
    return { stop: true, kind: "early_win", reason: `early win: ${pct.toFixed(1)}% >= ${opts.winAt5Pct}% at 5 bets` };
  }
  if (n === 10 && pct >= opts.winAt10Pct) {
    return { stop: true, kind: "early_win", reason: `early win: ${pct.toFixed(1)}% >= ${opts.winAt10Pct}% at 10 bets` };
  }
  if (n > 10 && pct >= opts.winAfter10Pct) {
    return { stop: true, kind: "early_win", reason: `early win: ${pct.toFixed(1)}% >= ${opts.winAfter10Pct}% after 10 bets` };
  }
  if (n > 15 && pct >= opts.winAfter15Pct) {
    return { stop: true, kind: "early_win", reason: `early win: ${pct.toFixed(1)}% >= ${opts.winAfter15Pct}% after 15 bets` };
  }
  if (n > 25 && pct >= opts.winAfter25Pct) {
    return { stop: true, kind: "early_win", reason: `early win: ${pct.toFixed(1)}% >= ${opts.winAfter25Pct}% after 25 bets` };
  }
  if (n === 5 && pct <= opts.killAt5Pct) {
    return { stop: true, kind: "kill", reason: `early kill: ${pct.toFixed(1)}% <= ${opts.killAt5Pct}% at 5 bets` };
  }
  if (n === 10 && pct < opts.killAt10Pct) {
    return { stop: true, kind: "kill", reason: `early kill: ${pct.toFixed(1)}% < ${opts.killAt10Pct}% at 10 bets` };
  }
  if (n >= opts.minSamples && pct < opts.stopBelowPct) {
    return { stop: true, kind: "kill", reason: `accuracy ${pct.toFixed(1)}% < ${opts.stopBelowPct}% after ${n} bets` };
  }
  return { stop: false, kind: null, reason: null };
}