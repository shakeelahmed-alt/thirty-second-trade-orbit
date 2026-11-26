import { describe, expect, it } from "vitest";
import { paperStatusData } from "@/components/research/model-status-data";
import type { PredictionEvidence } from "@/lib/research/metrics";

function row(slot: number, hit: boolean | null = true, abstained = false): PredictionEvidence {
  return { id: String(slot), model_id: "model", run_mode: "paper_auto", period_number: `2026112510005${String(slot).padStart(4, "0")}`, issued_at_utc: "2026-11-25T00:00:00Z", data_through_period: "20261124100052880", hit, abstained, resolved_at_utc: "2026-11-25T00:05:00Z" };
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
});