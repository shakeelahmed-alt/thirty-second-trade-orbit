import { describe, expect, it } from "vitest";
import golden from "./fixtures/python-golden.json";
import { predictAccuracyChampion } from "@/lib/models/accuracy-champion";
import { predictBayesian } from "@/lib/models/bayesian";
import { detectPeriodGap, predictWithModel, type ModelRecord } from "@/lib/models/engine";
import { normalizeLutColor, predictLut, updateLutState, type LutFamily } from "@/lib/models/lut";
import { binomPValueTwoSided, predictMarkov, wilsonConfidenceInterval } from "@/lib/models/markov";
import {
  ModelValidationError,
  type AccuracyChampionState,
  type BayesianMixtureState,
  type DrawRow,
  type LutFrozenTables,
  type MarkovConfig,
} from "@/lib/models/types";

const historyDraws = golden.history_draws as DrawRow[];
const historyNumbers = historyDraws.map((d) => d.result_number);

describe("Python-to-TypeScript golden numerical parity (real archive states)", () => {
  it("matches original Python _bayesian_mixture.py to 12+ decimal places", () => {
    const state = golden.bayesian.state_slice as unknown as BayesianMixtureState;
    const expected = golden.bayesian.expected;
    const actual = predictBayesian(state, historyNumbers);

    expect(actual.pick).toBe(expected.pick);
    expect(actual.abstained).toBe(expected.abstained);
    expect(actual.edge).toBeCloseTo(expected.edge, 12);
    expect(actual.confidence).toBeCloseTo(expected.confidence, 12);
    expect(actual.rule).toBe(expected.rule);
    expect(actual.details).toHaveLength(expected.details.length);
    for (let i = 0; i < expected.details.length; i++) {
      expect(actual.details[i]!.support).toBe(expected.details[i]!.support);
      expect(actual.details[i]!.weight).toBeCloseTo(expected.details[i]!.weight, 12);
      expect(actual.details[i]!.edge).toBeCloseTo(expected.details[i]!.edge, 12);
    }
  });

  it("matches original Python _accuracy_champion.py across all 5 members", () => {
    const state = golden.accuracy_champion.state_slice as unknown as AccuracyChampionState;
    const expected = golden.accuracy_champion.expected;
    const actual = predictAccuracyChampion(state, historyNumbers);

    expect(actual.pick).toBe(expected.pick);
    expect(actual.agreement).toBe(expected.agreement);
    expect(actual.votes).toBe(expected.votes);
    expect(actual.abstained).toBe(expected.abstained);
    expect(actual.rule).toBe(expected.rule);
    expect(actual.details).toEqual(expected.details);
  });

  it("matches original Python _lut.py across all 6 families including size2 (distinct from color2)", () => {
    const tables = golden.lut_frozen.tables_slice as unknown as LutFrozenTables;
    const families: LutFamily[] = ["digit2", "size2", "size3", "color2", "agree_d2_s3", "agree_d2_s3_c2"];

    for (const fam of families) {
      const expected = golden.lut_frozen.expected_by_family[fam];
      const actual = predictLut(tables, historyDraws, fam);
      expect(actual.pick).toBe(expected.pick);
      expect(actual.confidence).toBeCloseTo(expected.confidence, 12);
      expect(actual.rule).toBe(expected.rule);
    }

    // Explicitly confirm size2 and color2 diverge on this real fixture and do not alias
    const size2Res = predictLut(tables, historyDraws, "size2");
    const color2Res = predictLut(tables, historyDraws, "color2");
    expect(size2Res.pick).toBe("big");
    expect(color2Res.pick).toBe("small");
    expect(size2Res.confidence).not.toBeCloseTo(color2Res.confidence, 4);
  });

  it("matches original Python rolling LUT state prediction", () => {
    const tables = golden.lut_rolling.tables_slice as unknown as LutFrozenTables;
    const expected = golden.lut_rolling.expected;
    const actual = predictLut(tables, historyDraws, "agree_d2_s3_c2");

    expect(actual.pick).toBe(expected.pick);
    expect(actual.confidence).toBeCloseTo(expected.confidence, 12);
    expect(actual.rule).toBe(expected.rule);
  });

  it("normalizes dual-color violet strings to Python 3-color LUT keys and preserves meta.n_updates", () => {
    expect(normalizeLutColor("red,violet", 0)).toBe("violet");
    expect(normalizeLutColor("green,violet", 5)).toBe("violet");
    expect(normalizeLutColor("violet", 0)).toBe("violet");
    expect(normalizeLutColor("red", 2)).toBe("red");
    expect(normalizeLutColor("green", 7)).toBe("green");

    const tables: LutFrozenTables = {
      digit2: { "1|0": { big: 60, small: 40 } },
      size2: { "small|small": { big: 60, small: 40 } },
      size3: { "big|small|small": { big: 90, small: 50 } },
      color2: { "green|violet": { big: 70, small: 30 } },
    };
    const py3ColorHist: DrawRow[] = [
      { period_number: "20261126100051366", result_number: 6, color: "red", size: "big" },
      { period_number: "20261126100051367", result_number: 1, color: "green", size: "small" },
      { period_number: "20261126100051368", result_number: 0, color: "violet", size: "small" },
    ];
    const liveDualColorHist: DrawRow[] = [
      { period_number: "20261126100051366", result_number: 6, color: "red", size: "big" },
      { period_number: "20261126100051367", result_number: 1, color: "green", size: "small" },
      { period_number: "20261126100051368", result_number: 0, color: "red,violet", size: "small" },
    ];

    const predPy = predictLut(tables, py3ColorHist, "agree_d2_s3_c2");
    const predLive = predictLut(tables, liveDualColorHist, "agree_d2_s3_c2");
    expect(predLive.abstained).toBe(false);
    expect(predLive.pick).toBe("big");
    expect(predLive).toEqual(predPy);

    const updated = updateLutState(
      { meta: { last_period: "20261126100051368", n_updates: 168281 }, tables },
      liveDualColorHist,
      { period_number: "20261126100051369", result_number: 7, color: "green", size: "big" },
    );
    expect(updated.tables.color2["green|violet"]).toEqual({ big: 71, small: 30 });
    expect(Object.keys(updated.tables.color2).filter((k) => k.includes(","))).toHaveLength(0);
    expect(updated.meta?.["n_updates"]).toBe(168282);
    expect(updated.meta?.n_rolling_updates).toBe(168282);
  });

  it("matches original Python _model.py for Markov v1 and calibrated Markov v2", () => {
    const v1Cfg = golden.markov_v1.config as unknown as MarkovConfig;
    const v1Exp = golden.markov_v1.expected;
    const v1Act = predictMarkov(historyNumbers, v1Cfg);
    expect(v1Act.pick).toBe(v1Exp.pick);
    expect(v1Act.abstained).toBe(v1Exp.abstained);
    expect(v1Act.rule).toBe(v1Exp.rule);
    expect(v1Act.probs.big).toBeCloseTo(v1Exp.probs.big, 12);
    expect(v1Act.probs.small).toBeCloseTo(v1Exp.probs.small, 12);

    const v2Cfg = golden.markov_v2.config as unknown as MarkovConfig;
    const v2Exp = golden.markov_v2.expected;
    const v2Act = predictMarkov(historyNumbers, v2Cfg);
    expect(v2Act.pick).toBe(v2Exp.pick);
    expect(v2Act.abstained).toBe(v2Exp.abstained);
    expect(v2Act.rule).toBe(v2Exp.rule);
    expect(v2Act.probs.big).toBeCloseTo(v2Exp.probs.big, 12);
    expect(v2Act.probs.small).toBeCloseTo(v2Exp.probs.small, 12);
  });
});

describe("Research integrity & defensive validation guards", () => {
  it("enforces train_window_draws internally inside predictMarkov", () => {
    const cfg: MarkovConfig = { model_id: "wingo_30s_size_v1", train_window_draws: 20 };
    const padded = [...Array.from({ length: 80 }, () => 9), ...historyNumbers];
    const fullCall = predictMarkov(padded, cfg);
    const manualSlice = predictMarkov(padded.slice(-20), cfg);
    expect(fullCall.probs.big).toBeCloseTo(manualSlice.probs.big, 14);
    expect(fullCall.pick).toBe(manualSlice.pick);
  });

  it("rejects missing or malformed trained states explicitly without falling back to Markov", () => {
    const baseRecord: Omit<ModelRecord, "family" | "state_json"> = {
      model_id: "test_model",
      display_name: "Test",
      status: "research_only",
      online_update: false,
      config_json: { train_window_draws: 100 },
      watermark_period: null,
      n_rolling_updates: 0,
      cumulative_hits: 0,
      cumulative_bets: 0,
      cumulative_abstains: 0,
    };

    for (const family of ["bayesian_mixture", "accuracy_champion", "lut_frozen", "lut_rolling"] as const) {
      expect(() =>
        predictWithModel({ ...baseRecord, family, state_json: null }, historyDraws),
      ).toThrow(ModelValidationError);
    }

    // Reject unknown LUT family
    const tables = golden.lut_frozen.tables_slice as unknown as LutFrozenTables;
    expect(() =>
      predictLut(tables, historyDraws, "bogus_family" as unknown as LutFamily),
    ).toThrow(ModelValidationError);
  });

  it("computes exact small-N binomial p-values and 95% Wilson confidence intervals", () => {
    // Exact two-sided binomial p-values verified against scipy.stats.binomtest
    expect(binomPValueTwoSided(9, 10, 0.5)).toBeCloseTo(0.021484375, 6);
    expect(binomPValueTwoSided(5, 10, 0.5)).toBeCloseTo(1.0, 6);
    expect(binomPValueTwoSided(16, 20, 0.5)).toBeCloseTo(0.01181793212890625, 6);
    // Large-N imported Accuracy Champion report (50982 / 100000 -> exact 5.375e-10)
    expect(binomPValueTwoSided(50982, 100000, 0.5)).toBeCloseTo(5.38e-10, 11);

    const ci = wilsonConfidenceInterval(50982, 100000);
    expect(ci.low).toBeCloseTo(0.50672, 4);
    expect(ci.high).toBeCloseTo(0.51292, 4);
  });

  it("detects intra-day sequence gaps while allowing midnight period rollovers", () => {
    expect(detectPeriodGap("20261117100052448", "20261117100052449")).toEqual({
      hasGap: false,
      missingCount: 0,
      isDailyRollover: false,
    });
    expect(detectPeriodGap("20261117100052448", "20261117100052452")).toEqual({
      hasGap: true,
      missingCount: 3,
      isDailyRollover: false,
    });
    expect(detectPeriodGap("20261117100052880", "20261118100050001")).toEqual({
      hasGap: false,
      missingCount: 0,
      isDailyRollover: true,
    });
  });
});