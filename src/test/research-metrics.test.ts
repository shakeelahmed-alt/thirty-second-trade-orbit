import { describe, expect, it } from "vitest";
import {
  aggregateAccuracy,
  analyzeStreaks,
  eligiblePrediction,
  prepareEvidence,
  timeBucket,
  type PredictionEvidence,
} from "@/lib/research/metrics";
function row(slot: number, hit: boolean | null = true, abstained = false): PredictionEvidence {
  return {
    id: String(slot),
    model_id: "model",
    run_mode: "paper",
    period_number: `2026112510005${String(slot).padStart(4, "0")}`,
    issued_at_utc: "2026-11-25T00:00:00Z",
    data_through_period: "20261124100052880",
    hit,
    abstained,
    resolved_at_utc: "2026-11-25T23:59:00Z",
  };
}
describe("Research evidence rules", () => {
  it("uses Pakistan local day without changing UTC input", () => {
    const utc = "2026-11-25T20:00:00Z";
    expect(timeBucket(utc, "daily")).toBe("2026-11-26");
    expect(utc).toBe("2026-11-25T20:00:00Z");
  });
  it("groups weeks from Monday in PKT and months across local midnight", () => {
    expect(timeBucket("2026-11-29T20:00:00Z", "weekly")).toBe("2026-11-30");
    expect(timeBucket("2026-11-30T20:00:00Z", "monthly")).toBe("2026-12");
  });
  it("excludes future-data leakage and late issuance", () => {
    expect(eligiblePrediction({ ...row(1), data_through_period: row(1).period_number })).toBe(
      false,
    );
    expect(eligiblePrediction({ ...row(1), issued_at_utc: "2026-11-25T00:00:31Z" })).toBe(false);
    expect(eligiblePrediction(row(1))).toBe(true);
  });
  it("weights accuracy by predictions and counts abstentions separately", () => {
    const result = aggregateAccuracy(
      [row(1), row(2, false), row(3, true), row(4, null, true)],
      "daily",
    )[0];
    expect(result?.accuracy).toBe(2 / 3);
    expect(result?.coverage).toBe(3 / 4);
    expect(result?.incorrect).toBe(1);
    expect(result?.abstains).toBe(1);
  });
  it("breaks streaks at missing periods and abstentions", () => {
    const result = analyzeStreaks([
      row(1),
      row(2),
      row(4),
      row(5, null, true),
      row(6, false),
      row(7, false),
    ]);
    expect(result.longestCorrect).toBe(2);
    expect(result.longestIncorrect).toBe(2);
    expect(result.gapBreaks).toBe(1);
    expect(result.distribution.find((x) => x.length === 1)?.correct).toBe(1);
  });
  it("deduplicates earliest issuance without selecting a favorable result", () => {
    const r = prepareEvidence([
      row(1, false),
      { ...row(1, true), id: "later", issued_at_utc: "2026-11-25T00:00:01Z" },
    ]);
    expect(r.rows[0]?.hit).toBe(false);
    expect(r.duplicates).toBe(1);
  });
  it("never merges separate model streaks", () => {
    expect(analyzeStreaks([row(1), { ...row(2), model_id: "other" }]).longestCorrect).toBe(1);
  });
});
