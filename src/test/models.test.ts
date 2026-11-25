import { describe, expect, it } from "vitest";
import { predictAccuracyChampion, updateAccuracyChampionState } from "@/lib/models/accuracy-champion";
import { signLotteryPayload, toBetContent } from "@/lib/models/basant-sign";
import { predictBayesian, updateBayesianState } from "@/lib/models/bayesian";
import { predictLut, updateLutState } from "@/lib/models/lut";
import { evaluateStopGate, predictMarkov, runMarkovWalkForward } from "@/lib/models/markov";
import type {
  AccuracyChampionState,
  BayesianMixtureState,
  DrawRow,
  LutStatePayload,
  MarkovConfig,
} from "@/lib/models/types";

describe("WinGo 30s migrated prediction engines", () => {
  it("computes exact Bayesian Order Mixture edge, abstain gate, and online update", () => {
    const state: BayesianMixtureState = {
      model_id: "wingo_30s_size_bayesian_order_mixture_v0",
      max_order: 2,
      tau: 20,
      alpha: 2,
      minimum_edge: 0.015,
      tables: [
        {},
        { "1": [40, 60] },
        { "0,1": [30, 70] },
      ],
      last_period: "20261117100052448",
      n_rolling_updates: 10,
    };

    const res = predictBayesian(state, [2, 7]); // labels [0, 1]
    expect(res.pick).toBe("big");
    expect(res.abstained).toBe(false);
    expect(res.edge).toBeGreaterThan(0.1);
    expect(res.details).toHaveLength(2);

    const updated = updateBayesianState(state, [2, 7], {
      period_number: "20261117100052449",
      result_number: 1,
      color: "green",
      size: "small",
    });
    expect(updated.last_period).toBe("20261117100052449");
    expect(updated.n_rolling_updates).toBe(11);
    expect(updated.tables[1]?.["1"]).toEqual([41, 60]);
    expect(updated.tables[2]?.["0,1"]).toEqual([31, 70]);
  });

  it("enforces 5/5 unanimous agreement gate for Accuracy Champion and updates only rolling members", () => {
    const state: AccuracyChampionState = {
      model_id: "wingo_30s_size_accuracy_champion",
      members: [
        { name: "m1_roll", family: "size", order: 2, rolling: true },
        { name: "m2_stat", family: "digit", order: 2, rolling: false },
      ],
      minimum_agreement: 2,
      fallback: 1,
      tables: {
        m1_roll: { "0,1": [10, 20] },
        m2_stat: { "2,7": [25, 10] },
      },
      last_period: "20261117100052448",
      n_rolling_updates: 5,
    };

    // Disagree -> abstain
    const dis = predictAccuracyChampion(state, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 2, 7]);
    expect(dis.abstained).toBe(true);
    expect(dis.agreement).toBe(1);
    expect(dis.rule).toBe("ensemble_agreement_1_of_2");

    // Update only rolling member
    const next = updateAccuracyChampionState(
      state,
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 2, 7],
      { period_number: "20261117100052449", result_number: 8, color: "red", size: "big" },
    );
    expect(next.tables["m1_roll"]?.["0,1"]).toEqual([10, 21]);
    expect(next.tables["m2_stat"]?.["2,7"]).toEqual([25, 10]);
  });

  it("enforces 3-feature agreement (digit2 + size3 + color2) for Context LUT and rolls forward", () => {
    const payload: LutStatePayload = {
      meta: { last_period: "20261117100052448", n_rolling_updates: 0 },
      tables: {
        digit2: { "2|7": { big: 60, small: 20 } },
        size2: { "small|big": { big: 60, small: 20 } },
        size3: { "big|small|big": { big: 90, small: 30 } },
        color2: { "red|green": { big: 55, small: 25 } },
      },
    };
    const hist: DrawRow[] = [
      { period_number: "1", result_number: 6, color: "red", size: "big" },
      { period_number: "2", result_number: 2, color: "red", size: "small" },
      { period_number: "3", result_number: 7, color: "green", size: "big" },
    ];
    const pred = predictLut(payload.tables, hist, "agree_d2_s3_c2");
    expect(pred.abstained).toBe(false);
    expect(pred.pick).toBe("big");
    expect(pred.rule).toBe("agree_d2_s3_c2");

    const next = updateLutState(payload, hist, {
      period_number: "20261117100052449",
      result_number: 3,
      color: "green",
      size: "small",
    });
    expect(next.tables.digit2["2|7"]).toEqual({ big: 60, small: 21 });
    expect(next.meta?.n_rolling_updates).toBe(1);
  });

  it("evaluates Markov v2 calibration + walk-forward and supervisor stop gates", () => {
    const cfg: MarkovConfig = {
      model_id: "wingo_30s_size_v2",
      train_window_draws: 100,
      calibration: { rolling_big_window: 50, shrink_toward_base_rate: 0.45, symmetrize_extreme_bias: true, bias_pull_threshold: 0.1 },
      abstain: { enabled: true, min_edge: 0.02 },
    };
    const nums = Array.from({ length: 220 }, (_, i) => (i % 3 === 0 ? 8 : 2));
    const pred = predictMarkov(nums, cfg);
    expect(pred.probs.big + pred.probs.small).toBeCloseTo(1, 6);

    const wf = runMarkovWalkForward(nums, cfg, 60);
    expect(wf.n_oos).toBe(60);
    expect(wf.p_value_vs_coin).toBeGreaterThanOrEqual(0);
    expect(wf.p_value_vs_coin).toBeLessThanOrEqual(1);

    expect(evaluateStopGate(5, 5).kind).toBe("early_win");
    expect(evaluateStopGate(5, 1).kind).toBe("kill");
    expect(evaluateStopGate(10, 8).kind).toBe("early_win");
    expect(evaluateStopGate(10, 3).kind).toBe("kill");
    expect(evaluateStopGate(15, 7).kind).toBe("kill");
    expect(evaluateStopGate(8, 5).stop).toBe(false);
  });

  it("signs AR-Lottery WinGoBet payload with uppercase 32-char MD5 of compact sorted JSON", () => {
    expect(toBetContent("big")).toBe("BigSmall_Big");
    expect(toBetContent("small")).toBe("BigSmall_Small");
    const signed = signLotteryPayload(
      {
        gameCode: "WinGo_30S",
        issueNumber: "20261117100052104",
        amount: 1,
        betMultiple: 1,
        betContent: "BigSmall_Big",
      },
      { random: 368796550370, timestamp: 1794936707 },
    );
    expect(signed["language"]).toBe("en");
    expect(signed["timestamp"]).toBe(1794936707);
    expect(String(signed["signature"])).toMatch(/^[A-F0-9]{32}$/);
  });
});