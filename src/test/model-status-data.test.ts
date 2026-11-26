import { describe, expect, it } from "vitest";
import {
  classifyModelConfigStatus,
  classifyPaperRuntimeStatus,
  classifyPredictionStatus,
  deriveNextPaperConsensus,
  filterPredictionHistory,
  paperStatusData,
  summarizeStatusCounts,
} from "@/components/research/model-status-data";
import type { PredictionEvidence } from "@/lib/research/metrics";

function row(slot: number, hit: boolean | null = true, abstained = false): PredictionEvidence {
  return {
    id: String(slot),
    model_id: "model",
    run_mode: "paper_auto",
    period_number: `2026112510005${String(slot).padStart(4, "0")}`,
    issued_at_utc: "2026-11-25T00:00:00Z",
    data_through_period: "20261124100052880",
    predicted_size: abstained ? null : "big",
    actual_number: 7,
    actual_size: "big",
    hit,
    abstained,
    resolved_at_utc: "2026-11-25T00:05:00Z",
  };
}
describe("Frontend paper status evidence", () => {
  it("preserves Python OBSERVED/ABSTAIN/HIT/MISS/PENDING/PREDICTED lifecycle semantics consistently", () => {
    const result = paperStatusData(
      [
        row(1, true, false), // HIT
        row(2, false, false), // MISS
        row(3, null, true), // OBSERVED (resolved abstention with authoritative outcome)
        { ...row(4, null, false), resolved_at_utc: null, actual_size: "big", actual_number: 7 }, // PENDING (unresolved directional pick with draw)
        { ...row(5, null, false), resolved_at_utc: null, actual_size: null, actual_number: null, predicted_size: "small" }, // PREDICTED
        { ...row(6, null, true), resolved_at_utc: null, actual_size: null, actual_number: null, predicted_size: null }, // ABSTAIN (pending outcome)
        { ...row(7), run_mode: "historical" }, // excluded (non paper_auto)
      ],
      "model",
    );
    expect(result.hits).toBe(1);
    expect(result.incorrect).toBe(1);
    expect(result.abstains).toBe(1); // resolved abstentions for coverage
    expect(result.processed).toBe(3);
    expect(result.observed).toBe(1); // resolved abstained period whose draw arrived
    expect(result.abstainPending).toBe(1); // open abstention awaiting draw
    expect(result.predicted).toBe(1);
    expect(result.pendingOnly).toBe(1);
    expect(result.pending).toBe(3); // rows 4, 5, 6 have resolved_at_utc === null
    expect(result.issued).toBe(6);
    expect(
      result.hits +
        result.incorrect +
        result.observed +
        result.abstainPending +
        result.pendingOnly +
        result.predicted,
    ).toBe(result.issued);
    expect(result.accuracy).toBe(0.5);
    expect(result.coverage).toBeCloseTo(2 / 3, 6);
  });
  it("excludes duplicate and future-data predictions", () => {
    const res = paperStatusData(
      [row(1), { ...row(1), id: "duplicate" }, { ...row(2), data_through_period: row(2).period_number }],
      "model",
    );
    expect(res.processed).toBe(1);
    expect(res.observed).toBe(0);
  });
  it("maps all stored model configuration statuses without N/A and separates runtime paper health", () => {
    for (const stored of [
      "baseline",
      "hourly_live_baseline",
      "research_only",
      "research_shadow_candidate",
      "research_champion",
    ]) {
      const mapped = classifyModelConfigStatus(stored);
      expect(mapped.label).not.toBe("N/A");
      expect(mapped.label.length).toBeGreaterThan(0);
    }
    expect(classifyModelConfigStatus("baseline").label).toBe("BASELINE");
    expect(classifyModelConfigStatus("hourly_live_baseline").label).toBe("HOURLY BASELINE");
    expect(classifyModelConfigStatus("research_only").label).toBe("RESEARCH ONLY");
    expect(classifyModelConfigStatus("research_shadow_candidate").label).toBe("SHADOW CANDIDATE");
    expect(classifyModelConfigStatus("research_champion").label).toBe("RESEARCH CHAMPION");
    expect(classifyPaperRuntimeStatus({ issued: 10, processed: 10, pending: 0, observed: 0 }).label).toBe("ACTIVE");
    expect(classifyPaperRuntimeStatus({ issued: 11, processed: 10, pending: 1, observed: 0 }).label).toBe("PENDING");
    expect(classifyPaperRuntimeStatus({ issued: 0, processed: 0, pending: 0, observed: 0 }).label).toBe("IDLE");
  });
  it("bounds current streak by missing periods", () => {
    expect(paperStatusData([row(1), row(2), row(4), row(5)], "model").streak).toBe("2 HIT");
  });
  it("clears current streak on abstention and pending periods", () => {
    expect(paperStatusData([row(1), row(2, null, true)], "model").streak).toBeNull();
    expect(paperStatusData([row(1), { ...row(2, null), resolved_at_utc: null }], "model").streak).toBeNull();
  });
  it("computes max HIT and MISS streaks bounded by missing periods", () => {
    const res = paperStatusData(
      [row(1, true), row(2, true), row(3, true), row(4, false), row(5, false)],
      "model",
    );
    expect(res.maxHitStreak).toBe(3);
    expect(res.maxMissStreak).toBe(2);
  });
  it("classifies all six prediction statuses and matches missing actual draws by period", () => {
    expect(classifyPredictionStatus(row(1, true)).status).toBe("HIT");
    expect(classifyPredictionStatus(row(2, false)).status).toBe("MISS");
    // Resolved abstention with authoritative outcome is OBSERVED (Python OBSERVE event)
    expect(classifyPredictionStatus(row(3, null, true)).status).toBe("OBSERVED");
    // Unresolved directional pick whose draw exists is PENDING resolution, not OBSERVED
    const unresolvedMatched = classifyPredictionStatus(
      { ...row(4, null, false), actual_size: null, actual_number: null, resolved_at_utc: null },
      { "20261125100050004": { result_number: 2, size: "small", color: "red" } },
    );
    expect(unresolvedMatched.status).toBe("PENDING");
    expect(unresolvedMatched.actualSize).toBe("small");
    expect(unresolvedMatched.actualNumber).toBe(2);
    expect(unresolvedMatched.actualColor).toBe("red");
    // Unresolved abstention whose draw already arrived is OBSERVED
    const unresolvedAbstainMatched = classifyPredictionStatus(
      { ...row(8, null, true), actual_size: null, actual_number: null, resolved_at_utc: null },
      { "20261125100050008": { result_number: 6, size: "big", color: "red" } },
    );
    expect(unresolvedAbstainMatched.status).toBe("OBSERVED");
    expect(unresolvedAbstainMatched.actualNumber).toBe(6);
    const predicted = classifyPredictionStatus({
      ...row(5, null, false),
      predicted_size: "small",
      actual_size: null,
      actual_number: null,
      resolved_at_utc: null,
    });
    expect(predicted.status).toBe("PREDICTED");
    const openAbstain = classifyPredictionStatus({
      ...row(6, null, true),
      predicted_size: null,
      actual_size: null,
      actual_number: null,
      resolved_at_utc: null,
    });
    expect(openAbstain.status).toBe("ABSTAIN");
  });
  it("derives next paper consensus and filters prediction history by track, model, and status", () => {
    const p1 = { ...row(10, null, false), model_id: "m1", predicted_size: "small", resolved_at_utc: null, actual_size: null, actual_number: null };
    const p2 = { ...row(10, null, false), id: "10b", model_id: "m2", predicted_size: "small", resolved_at_utc: null, actual_size: null, actual_number: null };
    const p3 = { ...row(10, null, true), id: "10c", model_id: "m3", predicted_size: null, resolved_at_utc: null, actual_size: null, actual_number: null };
    const consensus = deriveNextPaperConsensus([p1, p2, p3]);
    expect(consensus.signal).toBe("small");
    expect(consensus.agreeing).toBe(2);
    expect(consensus.totalModels).toBe(3);
    const filtered = filterPredictionHistory([p1, p2, p3, row(1, true)], {}, {
      modelId: "all",
      track: "paper_auto",
      status: "PREDICTED",
      date: "",
    });
    expect(filtered.length).toBe(2);
    const historicalOnly = filterPredictionHistory(
      [row(1, true), { ...row(2, true), run_mode: "paper_rolling_exp" }, { ...row(3, true), run_mode: "paper_frozen" }],
      {},
      { modelId: "all", track: "historical", status: "all", date: "" },
    );
    expect(historicalOnly.map((r) => r.prediction.run_mode)).toEqual(["paper_frozen"]);
  });

  it("separates fresh vs previous performance and keeps frozen and rolling tracks independent", () => {
    const prevFrozenMiss: PredictionEvidence = {
      ...row(2213, false, false),
      id: "prev-frozen-miss",
      model_id: "wingo_30s_size_lut_rolling_v0",
      period_number: "20261126100052213",
      issued_at_utc: "2026-11-26T18:26:01.000Z",
      data_through_period: "20261126100052212",
      resolved_at_utc: "2026-11-26T18:27:01.000Z",
    };
    const freshFrozenHit: PredictionEvidence = {
      ...row(2215, true, false),
      id: "fresh-frozen-hit",
      model_id: "wingo_30s_size_lut_rolling_v0",
      period_number: "20261126100052215",
      issued_at_utc: "2026-11-26T18:27:01.000Z",
      data_through_period: "20261126100052214",
      resolved_at_utc: "2026-11-26T18:28:01.000Z",
    };
    const freshFrozenObs: PredictionEvidence = {
      ...row(2217, null, true),
      id: "fresh-frozen-obs",
      model_id: "wingo_30s_size_lut_rolling_v0",
      period_number: "20261126100052217",
      issued_at_utc: "2026-11-26T18:28:01.000Z",
      data_through_period: "20261126100052216",
      resolved_at_utc: "2026-11-26T18:29:01.000Z",
    };
    const freshRollingMiss: PredictionEvidence = {
      ...freshFrozenHit,
      id: "fresh-rolling-miss",
      run_mode: "paper_rolling_exp",
      hit: false,
    };
    const all = [prevFrozenMiss, freshFrozenHit, freshFrozenObs, freshRollingMiss];

    const freshFrozen = paperStatusData(all, "wingo_30s_size_lut_rolling_v0", undefined, {
      runMode: "paper_auto",
      window: "fresh",
    });
    const prevFrozen = paperStatusData(all, "wingo_30s_size_lut_rolling_v0", undefined, {
      runMode: "paper_auto",
      window: "previous",
    });
    const freshRolling = paperStatusData(all, "wingo_30s_size_lut_rolling_v0", undefined, {
      runMode: "paper_rolling_exp",
      window: "fresh",
    });

    expect(freshFrozen.hits).toBe(1);
    expect(freshFrozen.incorrect).toBe(0);
    expect(freshFrozen.observed).toBe(1);
    expect(prevFrozen.hits).toBe(0);
    expect(prevFrozen.incorrect).toBe(1);
    expect(freshRolling.hits).toBe(0);
    expect(freshRolling.incorrect).toBe(1);

    // History filter preserves both windows cleanly
    expect(
      filterPredictionHistory(all, {}, { modelId: "all", track: "paper_auto", status: "all", date: "", epoch: "fresh" }).map(
        (r) => r.prediction.id,
      ),
    ).toEqual(["fresh-frozen-obs", "fresh-frozen-hit"]);
    expect(
      filterPredictionHistory(all, {}, { modelId: "all", track: "paper_auto", status: "all", date: "", epoch: "previous" }).map(
        (r) => r.prediction.id,
      ),
    ).toEqual(["prev-frozen-miss"]);
  });

  it("produces identical counters and accuracy between paperStatusData and filterPredictionHistory under identical filters", () => {
    const dataset: PredictionEvidence[] = [
      {
        ...row(2210, true, false),
        id: "prev-hit",
        period_number: "20261126100052210",
        issued_at_utc: "2026-11-26T18:24:31.000Z",
        data_through_period: "20261126100052209",
        resolved_at_utc: "2026-11-26T18:25:31.000Z",
      },
      {
        ...row(2215, true, false),
        id: "fresh-hit",
        period_number: "20261126100052215",
        issued_at_utc: "2026-11-26T18:27:01.000Z",
        data_through_period: "20261126100052214",
        resolved_at_utc: "2026-11-26T18:28:01.000Z",
      },
      {
        ...row(2216, false, false),
        id: "fresh-miss",
        period_number: "20261126100052216",
        issued_at_utc: "2026-11-26T18:27:31.000Z",
        data_through_period: "20261126100052215",
        resolved_at_utc: "2026-11-26T18:28:31.000Z",
      },
      {
        ...row(2217, null, true),
        id: "fresh-obs",
        period_number: "20261126100052217",
        issued_at_utc: "2026-11-26T18:28:01.000Z",
        data_through_period: "20261126100052216",
        resolved_at_utc: "2026-11-26T18:29:01.000Z",
      },
      {
        ...row(2218, null, true),
        id: "fresh-abs-open",
        period_number: "20261126100052218",
        issued_at_utc: "2026-11-26T18:28:31.000Z",
        data_through_period: "20261126100052217",
        actual_number: null,
        actual_size: null,
        resolved_at_utc: null,
      },
      {
        ...row(2219, null, false),
        id: "fresh-pred-open",
        period_number: "20261126100052219",
        issued_at_utc: "2026-11-26T18:29:01.000Z",
        data_through_period: "20261126100052218",
        actual_number: null,
        actual_size: null,
        resolved_at_utc: null,
      },
      {
        ...row(2220, true, false),
        id: "rolling-fresh-hit",
        run_mode: "paper_rolling_exp",
        period_number: "20261126100052220",
        issued_at_utc: "2026-11-26T18:29:31.000Z",
        data_through_period: "20261126100052219",
        resolved_at_utc: "2026-11-26T18:30:31.000Z",
      },
      {
        ...row(2201, false, false),
        id: "legacy-historical",
        run_mode: "paper_frozen",
        period_number: "20261126100052201",
        issued_at_utc: "2026-11-26T18:20:01.000Z",
        data_through_period: "20261126100052200",
        resolved_at_utc: "2026-11-26T18:21:01.000Z",
      },
    ];

    for (const runMode of ["paper_auto", "paper_rolling_exp"] as const) {
      for (const window of ["fresh", "previous", "all"] as const) {
        const overall = paperStatusData(dataset, undefined, undefined, { runMode, window });
        const history = filterPredictionHistory(dataset, undefined, {
          modelId: "all",
          track: runMode,
          status: "all",
          date: "",
          epoch: window,
        });
        const histSummary = summarizeStatusCounts(history.map((r) => r.classified));

        expect(overall.issued).toBe(histSummary.total);
        expect(overall.hits).toBe(histSummary.HIT);
        expect(overall.incorrect).toBe(histSummary.MISS);
        expect(overall.observed).toBe(histSummary.OBSERVED);
        expect(overall.abstainPending).toBe(histSummary.ABSTAIN);
        expect(overall.pendingOnly).toBe(histSummary.PENDING);
        expect(overall.predicted).toBe(histSummary.PREDICTED);
        expect(overall.accuracy).toBe(histSummary.accuracy);
      }
    }
  });
});