import { describe, expect, it } from "vitest";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import { predictWithModel, type ModelRecord } from "@/lib/models/engine";
import { colorOfDigit, ModelValidationError, sizeOf, type DrawRow } from "@/lib/models/types";
import { PAPER_AUTO_RUN_MODE, buildPaperPredictionId } from "@/lib/research/paper-eval";
import {
  ONLINE_RESEARCH_MODEL_IDS,
  PAPER_ROLLING_EXP_RUN_MODE,
  advanceExperimentalRuntimeState,
  asExperimentalModelRecord,
  buildExperimentalPredictionId,
  createIsolatedRuntimeState,
  deserializeRuntimeState,
  evaluateFrozenVsRollingOffline,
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
});