import { describe, expect, it } from "vitest";
import {
  classifyPredictionStatus,
  deriveNextPaperConsensus,
  filterPredictionHistory,
  paperStatusData,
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
  it("counts genuine paper hits misses observations abstentions and pending separately", () => {
    const result = paperStatusData([row(1), row(2, false), row(3, null, true), { ...row(4, null), resolved_at_utc: null }, { ...row(5), run_mode: "historical" }], "model");
    expect(result.hits).toBe(1); expect(result.incorrect).toBe(1); expect(result.observed).toBe(3); expect(result.abstains).toBe(1); expect(result.pending).toBe(1); expect(result.accuracy).toBe(0.5);
  });
  it("excludes duplicate and future-data predictions", () => {
    expect(paperStatusData([row(1), { ...row(1), id: "duplicate" }, { ...row(2), data_through_period: row(2).period_number }], "model").observed).toBe(1);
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
    expect(classifyPredictionStatus(row(3, null, true)).status).toBe("ABSTAIN");
    const unresolvedMatched = classifyPredictionStatus(
      { ...row(4, null, false), actual_size: null, actual_number: null, resolved_at_utc: null },
      { "20261125100050004": { result_number: 2, size: "small", color: "red" } },
    );
    expect(unresolvedMatched.status).toBe("OBSERVED");
    expect(unresolvedMatched.actualSize).toBe("small");
    expect(unresolvedMatched.actualNumber).toBe(2);
    const predicted = classifyPredictionStatus({
      ...row(5, null, false),
      predicted_size: "small",
      actual_size: null,
      actual_number: null,
      resolved_at_utc: null,
    });
    expect(predicted.status).toBe("PREDICTED");
    const pending = classifyPredictionStatus({
      ...row(6, null, true),
      predicted_size: null,
      actual_size: null,
      actual_number: null,
      resolved_at_utc: null,
    });
    expect(pending.status).toBe("PENDING");
  });
  it("derives next paper consensus and filters prediction history by track, model, and status", () => {
    const p1 = { ...row(10, null, false), model_id: "m1", predicted_size: "small", resolved_at_utc: null, actual_size: null };
    const p2 = { ...row(10, null, false), id: "10b", model_id: "m2", predicted_size: "small", resolved_at_utc: null, actual_size: null };
    const p3 = { ...row(10, null, true), id: "10c", model_id: "m3", predicted_size: null, resolved_at_utc: null, actual_size: null };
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
  });
});