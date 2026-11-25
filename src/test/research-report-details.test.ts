import { expect, it } from "vitest";
import { evaluationCounts, evaluationDate } from "@/lib/research/report-details";
it("uses source evaluation dates rather than import dates", () => {
  expect(evaluationDate({ stamp_utc: "20261031T195040Z" })).toContain("01 Nov 2026");
  expect(evaluationDate({})).toBe("Not recorded in source");
});
it("preserves concrete Bayesian historical report counts", () => {
  const m = evaluationCounts({ n_played: 26000, n_eval: 100000, accuracy: 0.516884615384615 });
  expect(m?.hits).toBe(13439);
  expect(m?.incorrect).toBe(12561);
  expect(m?.abstains).toBe(74000);
});
