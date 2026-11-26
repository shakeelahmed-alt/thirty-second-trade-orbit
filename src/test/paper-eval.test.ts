import { describe, expect, it } from "vitest";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import type { ModelRecord } from "@/lib/models/engine";
import { colorOfDigit, sizeOf, type DrawRow } from "@/lib/models/types";
import { eligiblePrediction, type PredictionEvidence } from "@/lib/research/metrics";
import {
  buildPaperPredictionId,
  buildProspectivePaperPredictions,
  computePendingResolution,
  extractContiguousTail,
  FRESH_EVALUATION_EPOCH_ID,
  FRESH_EVALUATION_START_PERIOD,
  FRESH_EVALUATION_START_UTC,
  isInFreshEvaluationWindow,
  PAPER_AUTO_RUN_MODE,
  partitionByEvaluationWindow,
} from "@/lib/research/paper-eval";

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

function makeSequence(startSeq: number, count: number, datePrefix = "20261125"): DrawRow[] {
  const digits = [9, 2, 7, 4, 5, 1, 8, 0, 6, 3];
  return Array.from({ length: count }, (_, i) => {
    const p = `${datePrefix}10005${String(startSeq + i).padStart(4, "0")}`;
    return makeDraw(p, digits[i % digits.length]!);
  });
}

function makeSampleModels(): ModelRecord[] {
  const lutTable = { "0,1": { big: 60, small: 40 } };
  return [
    {
      model_id: "wingo_30s_size_v1",
      display_name: "Markov v1",
      family: "markov_v1",
      status: "baseline",
      online_update: false,
      config_json: { train_window_draws: 1000 },
      state_json: null,
      watermark_period: null,
      n_rolling_updates: 0,
      cumulative_hits: 6,
      cumulative_bets: 20,
      cumulative_abstains: 0,
    },
    {
      model_id: "wingo_30s_size_v2",
      display_name: "Markov v2",
      family: "markov_v2",
      status: "hourly_live_baseline",
      online_update: false,
      config_json: { train_window_draws: 1000, abstain: { enabled: true, min_edge: 0.02 } },
      state_json: null,
      watermark_period: null,
      n_rolling_updates: 0,
      cumulative_hits: 288,
      cumulative_bets: 547,
      cumulative_abstains: 0,
    },
    {
      model_id: "wingo_30s_size_lut_agree_v0",
      display_name: "Frozen LUT",
      family: "lut_frozen",
      status: "research_only",
      online_update: false,
      config_json: { family: "agree_d2_s3_c2" },
      state_json: { tables: { digit2: lutTable, size2: lutTable, size3: lutTable, color2: lutTable } },
      watermark_period: null,
      n_rolling_updates: 0,
      cumulative_hits: 657,
      cumulative_bets: 1315,
      cumulative_abstains: 0,
    },
    {
      model_id: "wingo_30s_size_bayesian_order_mixture_v0",
      display_name: "Bayesian Mixture",
      family: "bayesian_mixture",
      status: "research_shadow_candidate",
      online_update: true,
      config_json: {},
      state_json: {
        max_order: 3,
        alpha: 2,
        tau: 20,
        minimum_edge: 0.01,
        tables: [{}, {}, {}, {}],
      },
      watermark_period: null,
      n_rolling_updates: 0,
      cumulative_hits: 1340,
      cumulative_bets: 2518,
      cumulative_abstains: 7224,
    },
    {
      model_id: "wingo_30s_size_accuracy_champion",
      display_name: "Accuracy Champion",
      family: "accuracy_champion",
      status: "research_champion",
      online_update: true,
      config_json: {},
      state_json: {
        fallback: 1,
        members: [{ name: "s4", family: "size", order: 4, rolling: true }],
        tables: { s4: {} },
      },
      watermark_period: null,
      n_rolling_updates: 0,
      cumulative_hits: 4015,
      cumulative_bets: 7761,
      cumulative_abstains: 21980,
    },
  ];
}

describe("Automated prospective paper evaluation", () => {
  it("slices only the unbroken contiguous tail and bridges true midnight rollovers", () => {
    const older = makeSequence(100, 5, "20261117");
    const midnightRollover = [
      makeDraw("20261125100052879", 3),
      makeDraw("20261125100052880", 7),
      makeDraw("20261126100050001", 2),
    ];
    const tail = extractContiguousTail([...older, ...midnightRollover]);
    expect(tail.map((d) => d.period_number)).toEqual([
      "20261125100052879",
      "20261125100052880",
      "20261126100050001",
    ]);
  });

  it("refuses issuance once the target period has already closed (no look-ahead or late bias)", () => {
    const draws = makeSequence(2400, 20);
    const lastEndMs = parseWinGoPeriod("20261125100052419")!.endTimeMs;
    const targetEndMs = parseWinGoPeriod("20261125100052420")!.endTimeMs;

    const late = buildProspectivePaperPredictions({
      models: makeSampleModels(),
      sortedDraws: draws,
      nowMs: targetEndMs, // exact close time -> already closed
    });
    expect(late.rows).toHaveLength(0);
    expect(late.skippedReason).toBe("target_period_already_closed");

    const onTime = buildProspectivePaperPredictions({
      models: makeSampleModels(),
      sortedDraws: draws,
      nowMs: lastEndMs + 1000, // 29s before target closes
    });
    expect(onTime.skippedReason).toBeNull();
    expect(onTime.targetPeriod).toBe("20261125100052420");
    expect(onTime.rows).toHaveLength(5);
  });

  it("produces deterministic IDs, preserves models read-only, and passes research eligibility after resolution", () => {
    const models = makeSampleModels();
    const snapshotBefore = JSON.stringify(models);
    const draws = makeSequence(2400, 20);
    const lastEndMs = parseWinGoPeriod("20261125100052419")!.endTimeMs;

    const built = buildProspectivePaperPredictions({
      models,
      sortedDraws: draws,
      nowMs: lastEndMs + 1500,
    });

    expect(JSON.stringify(models)).toBe(snapshotBefore);
    expect(built.rows[0]?.prediction_id).toBe(
      buildPaperPredictionId("wingo_30s_size_v1", "20261125100052420"),
    );
    expect(built.rows[0]?.run_mode).toBe(PAPER_AUTO_RUN_MODE);

    const resolvedAt = new Date(lastEndMs + 60_500).toISOString();
    for (const row of built.rows) {
      const patch = computePendingResolution(row, { result_number: 8, size: "big" }, resolvedAt);
      const evidence: PredictionEvidence = {
        id: row.prediction_id,
        model_id: row.model_id,
        run_mode: row.run_mode,
        period_number: row.period_number,
        issued_at_utc: row.issued_at_utc,
        data_through_period: row.data_through_period,
        hit: patch.hit,
        abstained: row.abstained,
        resolved_at_utc: patch.resolved_at_utc,
      };
      expect(eligiblePrediction(evidence)).toBe(true);
    }
  });

  it("computes hit, miss, and abstain resolutions accurately", () => {
    const ts = "2026-11-25T23:40:00.000Z";
    expect(
      computePendingResolution(
        { period_number: "20261125100052800", predicted_size: "big", abstained: false },
        { period_number: "20261125100052800", result_number: 7, size: "big" },
        ts,
      ),
    ).toEqual({ actual_number: 7, actual_size: "big", hit: true, resolved_at_utc: ts });
    expect(
      computePendingResolution(
        { period_number: "20261125100052800", predicted_size: "small", abstained: false },
        { period_number: "20261125100052800", result_number: 7, size: "big" },
        ts,
      ),
    ).toEqual({ actual_number: 7, actual_size: "big", hit: false, resolved_at_utc: ts });
    expect(
      computePendingResolution(
        { period_number: "20261125100052800", predicted_size: null, abstained: true },
        { period_number: "20261125100052800", result_number: 7, size: "big" },
        ts,
      ),
    ).toEqual({ actual_number: 7, actual_size: "big", hit: null, resolved_at_utc: ts });

    // Rejects mismatched period numbers, contradictory digit/size pairs, and pre-close timestamps
    expect(() =>
      computePendingResolution(
        { period_number: "20261125100052800", predicted_size: "big", abstained: false },
        { period_number: "20261125100052801", result_number: 7, size: "big" },
        ts,
      ),
    ).toThrow(/Period mismatch/);
    expect(() =>
      computePendingResolution(
        { period_number: "20261125100052800", predicted_size: "big", abstained: false },
        { period_number: "20261125100052800", result_number: 7, size: "small" },
        ts,
      ),
    ).toThrow(/Draw size mismatch/);
    expect(() =>
      computePendingResolution(
        { period_number: "20261125100052880", predicted_size: "big", abstained: false },
        { period_number: "20261125100052880", result_number: 7, size: "big" },
        "2026-11-25T23:59:30.000Z", // before 24:00:00Z close
      ),
    ).toThrow(/before its closing boundary/);
  });

  it("partitions fresh vs previous evaluation records strictly at the recorded boundary without dropping rows", () => {
    expect(FRESH_EVALUATION_EPOCH_ID).toBe("fresh-prospective-v1");
    expect(FRESH_EVALUATION_START_PERIOD).toBe("20261126100052215");
    expect(FRESH_EVALUATION_START_UTC).toBe("2026-11-26T18:27:00.000Z");

    const before = { period_number: "20261126100052214", issued_at_utc: "2026-11-26T18:26:31.000Z" };
    const earlyIssued = { period_number: "20261126100052215", issued_at_utc: "2026-11-26T18:26:59.000Z" };
    const onBoundary = { period_number: "20261126100052215", issued_at_utc: "2026-11-26T18:27:01.000Z" };
    const after = { period_number: "20261126100052217", issued_at_utc: "2026-11-26T18:28:01.000Z" };

    expect(isInFreshEvaluationWindow(before)).toBe(false);
    expect(isInFreshEvaluationWindow(earlyIssued)).toBe(false);
    expect(isInFreshEvaluationWindow(onBoundary)).toBe(true);
    expect(isInFreshEvaluationWindow(after)).toBe(true);

    const split = partitionByEvaluationWindow([before, earlyIssued, onBoundary, after]);
    expect(split.previous).toHaveLength(2);
    expect(split.fresh).toHaveLength(2);
    expect(split.previous.length + split.fresh.length).toBe(4);
  });
});