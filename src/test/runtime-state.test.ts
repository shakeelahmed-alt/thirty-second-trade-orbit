import { describe, expect, it } from "vitest";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import { predictWithModel, type ModelRecord } from "@/lib/models/engine";
import { colorOfDigit, ModelValidationError, sizeOf, type DrawRow } from "@/lib/models/types";
import { PAPER_AUTO_RUN_MODE, buildPaperPredictionId } from "@/lib/research/paper-eval";
import {
  computeCalibrationMetrics,
  formatPredictionScore,
  isCalibrationEligibleModel,
} from "@/lib/research/calibration";
import type { PredictionEvidence } from "@/lib/research/metrics";
import {
  ONLINE_RESEARCH_MODEL_IDS,
  PAPER_ROLLING_EXP_RUN_MODE,
  advanceExperimentalRuntimeState,
  advanceRuntimeStateOverDraws,
  asExperimentalModelRecord,
  buildExperimentalPredictionId,
  createIsolatedRuntimeState,
  deserializeRuntimeState,
  evaluateFrozenVsRollingOffline,
  hydrateRuntimeStateRow,
  serializeRuntimeState,
  splitContiguousSegments,
} from "@/lib/research/runtime-state";

function makeDraw(period: string, digit: number): DrawRow {
  const parsed = parseWinGoPeriod(period);
  return {
    period_number: period,
    result_number: digit,
    color: colorOfDigit(digit),
    size: sizeOf(digit),
    drawn_at: parsed?.endTimeIso ?? null,
  };
}

function makeContiguousDraws(startSeq: number, count: number, datePrefix = "20261125"): DrawRow[] {
  const pattern = [9, 2, 7, 4, 8, 1, 6, 3, 5, 0, 9, 8, 7, 2, 6, 4];
  return Array.from({ length: count }, (_, i) => {
    const period = `${datePrefix}10005${String(startSeq + i).padStart(4, "0")}`;
    return makeDraw(period, pattern[i % pattern.length]!);
  });
}

function makeOnlineBaselines(): {
  champion: ModelRecord;
  bayesian: ModelRecord;
  lutRolling: ModelRecord;
  lutFrozen: ModelRecord;
} {
  return {
    champion: {
      model_id: "wingo_30s_size_accuracy_champion",
      display_name: "Accuracy Champion",
      family: "accuracy_champion",
      status: "research_champion",
      online_update: true,
      config_json: {},
      state_json: {
        model_id: "wingo_30s_size_accuracy_champion",
        members: [
          { name: "size_13_rolling", family: "size", order: 13, rolling: true },
          { name: "size_6_rolling", family: "size", order: 6, rolling: true },
          { name: "digit_2_frozen", family: "digit", order: 2, rolling: false },
        ],
        minimum_agreement: 3,
        fallback: 1,
        tables: { size_13_rolling: {}, size_6_rolling: {}, digit_2_frozen: { "9,2": [10, 40] } },
        last_period: "20261117100052448",
        n_rolling_updates: 58347,
      },
      watermark_period: "20261117100052448",
      n_rolling_updates: 58347,
      cumulative_hits: 4015,
      cumulative_bets: 7761,
      cumulative_abstains: 21980,
    },
    bayesian: {
      model_id: "wingo_30s_size_bayesian_order_mixture_v0",
      display_name: "Bayesian Order Mixture",
      family: "bayesian_mixture",
      status: "research_shadow_candidate",
      online_update: true,
      config_json: {},
      state_json: {
        model_id: "wingo_30s_size_bayesian_order_mixture_v0",
        max_order: 10,
        tau: 20,
        alpha: 2,
        minimum_edge: 0.01,
        tables: Array.from({ length: 11 }, () => ({})),
        last_period: "20261117100052448",
        n_rolling_updates: 13127,
      },
      watermark_period: "20261117100052448",
      n_rolling_updates: 13127,
      cumulative_hits: 1340,
      cumulative_bets: 2518,
      cumulative_abstains: 7224,
    },
    lutRolling: {
      model_id: "wingo_30s_size_lut_rolling_v0",
      display_name: "Rolling Context LUT",
      family: "lut_rolling",
      status: "research_only",
      online_update: true,
      config_json: { family: "agree_d2_s3_c2" },
      state_json: {
        meta: {
          mode: "rolling_live_state",
          family: "agree_d2_s3_c2",
          n_updates: 168281,
          last_period: "20261103100051375",
        },
        tables: { digit2: {}, size2: {}, size3: {}, color2: {} },
      },
      watermark_period: "20261103100051375",
      n_rolling_updates: 0,
      cumulative_hits: 421,
      cumulative_bets: 869,
      cumulative_abstains: 0,
    },
    lutFrozen: {
      model_id: "wingo_30s_size_lut_agree_v0",
      display_name: "Frozen Context LUT",
      family: "lut_frozen",
      status: "research_only",
      online_update: false,
      config_json: { family: "agree_d2_s3_c2" },
      state_json: { tables: { digit2: {}, size2: {}, size3: {}, color2: {} } },
      watermark_period: "202608",
      n_rolling_updates: 0,
      cumulative_hits: 657,
      cumulative_bets: 1315,
      cumulative_abstains: 0,
    },
  };
}

describe("Isolated experimental runtime state separation", () => {
  it("keeps baseline model_configs byte-for-byte immutable and rejects frozen models", () => {
    const models = makeOnlineBaselines();
    const draws = makeContiguousDraws(2400, 20);

    expect(() => createIsolatedRuntimeState(models.lutFrozen)).toThrow(ModelValidationError);
    expect(ONLINE_RESEARCH_MODEL_IDS).toHaveLength(3);

    for (const key of ["champion", "bayesian", "lutRolling"] as const) {
      const baseline = models[key];
      const baselineSnapshot = JSON.stringify(baseline);
      let runtime = createIsolatedRuntimeState(baseline);

      for (let i = 13; i < draws.length; i++) {
        const res = advanceExperimentalRuntimeState(runtime, draws.slice(0, i), draws[i]!);
        expect(res.status).toBe("updated");
        runtime = res.runtime;
      }

      expect(runtime.experimental_updates_count).toBe(7);
      expect(runtime.runtime_watermark_period).toBe(draws[draws.length - 1]!.period_number);
      expect(JSON.stringify(baseline)).toBe(baselineSnapshot);
    }
  });

  it("enforces duplicate prevention, out-of-order rejection, and gap-gated halts without fabricating transitions", () => {
    const models = makeOnlineBaselines();
    const draws = makeContiguousDraws(2400, 16);
    let runtime = createIsolatedRuntimeState(models.bayesian);

    const first = advanceExperimentalRuntimeState(runtime, draws.slice(0, 10), draws[10]!);
    expect(first.status).toBe("updated");
    runtime = first.runtime;
    const snapshotAfterFirst = JSON.stringify(runtime.state_json);

    // Duplicate replay of same period must be idempotent
    const dup = advanceExperimentalRuntimeState(runtime, draws.slice(0, 10), draws[10]!);
    expect(dup.status).toBe("duplicate_or_stale");
    expect(dup.runtime.experimental_updates_count).toBe(1);
    expect(dup.runtime.duplicate_skips_count).toBe(1);
    expect(JSON.stringify(dup.runtime.state_json)).toBe(snapshotAfterFirst);
    runtime = dup.runtime;

    // Out-of-order earlier period must be rejected
    const stale = advanceExperimentalRuntimeState(runtime, draws.slice(0, 9), draws[9]!);
    expect(stale.status).toBe("duplicate_or_stale");
    expect(stale.runtime.experimental_updates_count).toBe(1);
    runtime = stale.runtime;

    // Gap jump (skipping 2411, 2412 -> jumping to 2413) must halt without mutating counts
    const jumped = makeDraw("20261125100052413", 8);
    const halted = advanceExperimentalRuntimeState(runtime, draws.slice(0, 11), jumped);
    expect(halted.status).toBe("gap_halted");
    expect(halted.missingCount).toBe(2);
    expect(halted.runtime.gap_halts_count).toBe(1);
    expect(halted.runtime.last_gap_boundary).toEqual({
      from_period: "20261125100052410",
      to_period: "20261125100052413",
      missing_count: 2,
    });
    expect(JSON.stringify(halted.runtime.state_json)).toBe(snapshotAfterFirst);
  });

  it("preserves exact restart consistency across JSON serialization and midnight rollovers", () => {
    const models = makeOnlineBaselines();
    const midnightDraws: DrawRow[] = [
      ...makeContiguousDraws(2870, 11, "20261125"), // 2870..2880
      ...makeContiguousDraws(1, 10, "20261126"), // 0001..0010 (true midnight rollover, 0 missing)
    ];
    expect(splitContiguousSegments(midnightDraws)).toHaveLength(1);

    // Uninterrupted run
    let continuous = createIsolatedRuntimeState(models.champion);
    for (let i = 13; i < midnightDraws.length; i++) {
      continuous = advanceExperimentalRuntimeState(
        continuous,
        midnightDraws.slice(0, i),
        midnightDraws[i]!,
      ).runtime;
    }

    // Split run with persistence/restart mid-way across midnight rollover
    let restarted = createIsolatedRuntimeState(models.champion);
    for (let i = 13; i < 17; i++) {
      restarted = advanceExperimentalRuntimeState(
        restarted,
        midnightDraws.slice(0, i),
        midnightDraws[i]!,
      ).runtime;
    }
    const persisted = serializeRuntimeState(restarted);
    restarted = deserializeRuntimeState(persisted);
    for (let i = 17; i < midnightDraws.length; i++) {
      restarted = advanceExperimentalRuntimeState(
        restarted,
        midnightDraws.slice(0, i),
        midnightDraws[i]!,
      ).runtime;
    }

    expect(serializeRuntimeState(restarted)).toBe(serializeRuntimeState(continuous));
    const nextPredA = predictWithModel(asExperimentalModelRecord(models.champion, continuous), midnightDraws);
    const nextPredB = predictWithModel(asExperimentalModelRecord(models.champion, restarted), midnightDraws);
    expect(nextPredA).toEqual(nextPredB);
  });

  it("keeps frozen-baseline and rolling-experimental identifiers separate and evaluates offline across gaps", () => {
    const models = makeOnlineBaselines();
    const seg1 = makeContiguousDraws(100, 18, "20261125");
    const seg2 = makeContiguousDraws(200, 18, "20261125"); // 82-period gap

    const frozenId = buildPaperPredictionId("wingo_30s_size_lut_rolling_v0", "20261125100050120");
    const rollingId = buildExperimentalPredictionId("wingo_30s_size_lut_rolling_v0", "20261125100050120");
    expect(frozenId).not.toBe(rollingId);
    expect(frozenId.startsWith(`${PAPER_AUTO_RUN_MODE}:`)).toBe(true);
    expect(rollingId.startsWith(`${PAPER_ROLLING_EXP_RUN_MODE}:`)).toBe(true);

    const baselineSnapshot = JSON.stringify(models.lutRolling);
    const comparison = evaluateFrozenVsRollingOffline(models.lutRolling, [...seg1, ...seg2]);
    expect(comparison.segmentsEvaluated).toBe(2);
    expect(comparison.gapBoundariesSkipped).toBe(1);
    expect(comparison.frozen.stateMode).toBe("frozen_baseline");
    expect(comparison.frozen.runMode).toBe("paper_auto");
    expect(comparison.rolling.stateMode).toBe("rolling_experimental");
    expect(comparison.rolling.runMode).toBe("paper_rolling_exp");
    // 18 - 3 = 15 draws evaluated per contiguous segment -> 30 total, zero cross-gap transitions
    expect(comparison.frozen.evaluated).toBe(30);
    expect(comparison.rolling.evaluated).toBe(30);
    expect(comparison.inSampleDrawsSkipped).toBe(0);
    expect(comparison.finalRuntimeState.experimental_updates_count).toBe(30);
    expect(comparison.finalRuntimeState.baseline_updates_count).toBe(168281);
    expect(JSON.stringify(models.lutRolling)).toBe(baselineSnapshot);

    // Draws at or before baseline watermark must be skipped as in-sample, never scored out-of-sample
    const inSampleSeg = makeContiguousDraws(2430, 19, "20261117"); // ends 20261117100052448 == watermark
    const championComp = evaluateFrozenVsRollingOffline(models.champion, inSampleSeg);
    expect(championComp.inSampleDrawsSkipped).toBe(6);
    expect(championComp.frozen.evaluated).toBe(0);
    expect(championComp.rolling.evaluated).toBe(0);
    expect(championComp.finalRuntimeState.experimental_updates_count).toBe(0);
  });

  it("persists, hydrates, and idempotently advances isolated rolling states across contiguous segments without crossing gaps", () => {
    const models = makeOnlineBaselines();
    const seg1 = makeContiguousDraws(2408, 16, "20261125"); // 2408..2423 (gap after 20261117 watermark)
    const seg2 = makeContiguousDraws(2440, 16, "20261125"); // 16-period gap from 2423 -> 2440

    const initial = createIsolatedRuntimeState(models.bayesian);
    const firstBatch = advanceRuntimeStateOverDraws(initial, seg1);
    expect(firstBatch.changed).toBe(true);
    expect(firstBatch.gapBoundariesRecorded).toBe(1); // Nov 17 watermark -> Nov 25 segment start
    expect(firstBatch.updatedCount).toBe(6); // 16 - 10 (max_order=10)
    expect(firstBatch.runtime.runtime_watermark_period).toBe(seg1[seg1.length - 1]!.period_number);

    // Re-running on identical draws is completely idempotent (0 updates, changed=false)
    const repeat = advanceRuntimeStateOverDraws(firstBatch.runtime, seg1);
    expect(repeat.changed).toBe(false);
    expect(repeat.updatedCount).toBe(0);
    expect(repeat.gapBoundariesRecorded).toBe(0);

    // Simulate DB row persistence & reload, then advance across a second segment after a live gap
    const hydrated = hydrateRuntimeStateRow({
      model_id: firstBatch.runtime.model_id,
      family: firstBatch.runtime.family,
      state_mode: firstBatch.runtime.state_mode,
      run_mode: firstBatch.runtime.run_mode,
      schema_version: firstBatch.runtime.schema_version,
      baseline_watermark_period: firstBatch.runtime.baseline_watermark_period,
      baseline_updates_count: firstBatch.runtime.baseline_updates_count,
      runtime_watermark_period: firstBatch.runtime.runtime_watermark_period,
      experimental_updates_count: firstBatch.runtime.experimental_updates_count,
      gap_halts_count: firstBatch.runtime.gap_halts_count,
      duplicate_skips_count: firstBatch.runtime.duplicate_skips_count,
      last_gap_boundary: firstBatch.runtime.last_gap_boundary,
      state_json: firstBatch.runtime.state_json,
    });
    const secondBatch = advanceRuntimeStateOverDraws(hydrated, [...seg1, ...seg2]);
    expect(secondBatch.changed).toBe(true);
    expect(secondBatch.gapBoundariesRecorded).toBe(1);
    expect(secondBatch.updatedCount).toBe(6);
    expect(secondBatch.runtime.gap_halts_count).toBe(2);
    expect(secondBatch.runtime.experimental_updates_count).toBe(12);
    expect(secondBatch.runtime.last_gap_boundary).toEqual({
      from_period: seg1[seg1.length - 1]!.period_number,
      to_period: seg2[0]!.period_number,
      missing_count: 16,
    });
  });
});

describe("Confidence reporting semantics & probability calibration integrity", () => {
  it("emits truthful ModelSignal confidence and p_big/p_small semantics without altering underlying model algorithms", () => {
    const models = makeOnlineBaselines();
    const draws = makeContiguousDraws(2400, 16);

    // Accuracy Champion is a non-probabilistic vote ensemble -> confidence=null, p_big=null, agreement/votes preserved
    const champSig = predictWithModel(models.champion, draws);
    expect(champSig.confidence).toBeNull();
    expect(champSig.p_big).toBeNull();
    expect(champSig.p_small).toBeNull();
    expect(champSig.votes).toBe(3);
    expect(champSig.agreement).toBeGreaterThanOrEqual(2);

    // Bayesian Order Mixture reports predicted-side posterior probability [0.5, 1], never raw |edge|
    const bayesSig = predictWithModel(models.bayesian, draws);
    expect(bayesSig.p_big).not.toBeNull();
    expect(bayesSig.p_small).not.toBeNull();
    expect(bayesSig.confidence).toBeCloseTo(Math.max(bayesSig.p_big!, bayesSig.p_small!), 12);
    expect(bayesSig.confidence!).toBeGreaterThanOrEqual(0.5);

    // LUT agreement gate never fabricates p_big/p_small and sets confidence=null when disagreeing
    const lutSig = predictWithModel(models.lutRolling, draws);
    expect(lutSig.p_big).toBeNull();
    expect(lutSig.p_small).toBeNull();
    if (lutSig.abstained) expect(lutSig.confidence).toBeNull();

    // Offline comparison excludes non-probabilistic LUT & Champion from Brier/LogLoss/ECE
    const lutComp = evaluateFrozenVsRollingOffline(models.lutRolling, draws);
    expect(lutComp.frozen.calibrationEligible).toBe(false);
    expect(lutComp.frozen.brierScore).toBeNull();
    expect(lutComp.frozen.logLoss).toBeNull();
    expect(lutComp.frozen.ece).toBeNull();
  });

  it("rejects non-probabilistic models from calibration metrics and scores probabilistic models strictly on p_big", () => {
    expect(isCalibrationEligibleModel("wingo_30s_size_v1")).toBe(true);
    expect(isCalibrationEligibleModel("wingo_30s_size_v2")).toBe(true);
    expect(isCalibrationEligibleModel("wingo_30s_size_bayesian_order_mixture_v0")).toBe(true);
    expect(isCalibrationEligibleModel("wingo_30s_size_accuracy_champion")).toBe(false);
    expect(isCalibrationEligibleModel("wingo_30s_size_lut_agree_v0")).toBe(false);
    expect(isCalibrationEligibleModel("wingo_30s_size_lut_rolling_v0")).toBe(false);

    const legacyChampionRows: PredictionEvidence[] = [
      {
        id: "c1",
        model_id: "wingo_30s_size_accuracy_champion",
        run_mode: "paper_auto",
        period_number: "20261126100051001",
        issued_at_utc: "2026-11-26T08:20:02.000Z",
        data_through_period: "20261126100051000",
        predicted_size: "big",
        actual_size: "small",
        hit: false,
        abstained: false,
        resolved_at_utc: "2026-11-26T08:21:00.000Z",
        confidence: 1.0, // legacy misleading 5/5 ratio
        p_big: null,
        p_small: null,
        agreement: 5,
        votes: 5,
      },
    ];
    const champScore = formatPredictionScore(legacyChampionRows[0]!);
    expect(champScore.isProbability).toBe(false);
    expect(champScore.display).toBe("5/5 votes");

    const champCal = computeCalibrationMetrics(legacyChampionRows, "wingo_30s_size_accuracy_champion");
    expect(champCal.eligible).toBe(false);
    expect(champCal.brierScore).toBeNull();
    expect(champCal.logLoss).toBeNull();
    expect(champCal.ece).toBeNull();

    // Legacy Bayesian rows stored confidence=|edge| (~0.02) while p_big=0.52: calibration MUST use p_big!
    const legacyBayesianRows: PredictionEvidence[] = [
      {
        id: "b1",
        model_id: "wingo_30s_size_bayesian_order_mixture_v0",
        run_mode: "paper_auto",
        period_number: "20261126100051001",
        issued_at_utc: "2026-11-26T08:20:02.000Z",
        data_through_period: "20261126100051000",
        predicted_size: "big",
        actual_size: "big",
        hit: true,
        abstained: false,
        resolved_at_utc: "2026-11-26T08:21:00.000Z",
        confidence: 0.02, // legacy |edge| bug
        edge: 0.02,
        p_big: 0.52,
        p_small: 0.48,
      },
      {
        id: "b2",
        model_id: "wingo_30s_size_bayesian_order_mixture_v0",
        run_mode: "paper_auto",
        period_number: "20261126100051002",
        issued_at_utc: "2026-11-26T08:20:32.000Z",
        data_through_period: "20261126100051001",
        predicted_size: "small",
        actual_size: "big",
        hit: false,
        abstained: false,
        resolved_at_utc: "2026-11-26T08:21:30.000Z",
        confidence: 0.02,
        edge: -0.02,
        p_big: 0.48,
        p_small: 0.52,
      },
    ];
    const bayesScore = formatPredictionScore(legacyBayesianRows[0]!);
    expect(bayesScore.isProbability).toBe(true);
    expect(bayesScore.probability).toBeCloseTo(0.52, 8);
    expect(bayesScore.display).toBe("52.00%");

    const bayesCal = computeCalibrationMetrics(
      legacyBayesianRows,
      "wingo_30s_size_bayesian_order_mixture_v0",
    );
    expect(bayesCal.eligible).toBe(true);
    expect(bayesCal.nProbabilistic).toBe(2);
    // Hand-calculated: ((0.52 - 1)^2 + (0.48 - 1)^2) / 2 = (0.2304 + 0.2704) / 2 = 0.2504
    expect(bayesCal.brierScore).toBeCloseTo(0.2504, 6);
    expect(bayesCal.activeMeanPredictedWinProb).toBeCloseTo(0.52, 6);
    expect(bayesCal.activeEmpiricalWinRate).toBeCloseTo(0.5, 6);
  });
});