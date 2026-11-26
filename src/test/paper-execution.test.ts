import { describe, expect, it } from "vitest";
import {
  advanceSimulation,
  controlSimulation,
  emptySimulation,
  profitFor,
  simulationSchema,
  virtualAccount,
  type Simulation,
} from "@/lib/research/paper-execution";
import type { PredictionEvidence } from "@/lib/research/metrics";

const model = "wingo_30s_size_v1";
const start = Date.parse("2026-11-26T00:00:30Z");
// Explicit test scenario only, not application defaults or provider rates.
const settings = { opening: 100, stake: 10, winReturn: 1.8, deduction: 1 };
const session = (): Simulation => ({
  ...emptySimulation(),
  status: "ACTIVE",
  started: new Date(start).toISOString(),
  settings,
});
const prediction = (patch: Partial<PredictionEvidence> = {}): PredictionEvidence => ({
  id: "genuine-1",
  model_id: model,
  run_mode: "paper_auto",
  period_number: "20261126100050002",
  data_through_period: "20261126100050001",
  issued_at_utc: new Date(start + 1000).toISOString(),
  predicted_size: "big",
  actual_number: null,
  actual_size: null,
  hit: null,
  abstained: false,
  resolved_at_utc: null,
  ...patch,
});
const resolve = (s: Simulation, hit: boolean) =>
  advanceSimulation(
    s,
    [
      prediction({
        actual_number: hit ? 7 : 2,
        actual_size: hit ? "big" : "small",
        hit,
        resolved_at_utc: new Date(start + 31000).toISOString(),
      }),
    ],
    [model],
    start + 32000,
  );

describe("isolated virtual paper execution", () => {
  it("does not assume opening funds, payouts or deductions", () => {
    expect(virtualAccount(emptySimulation()).balance).toBeNull();
    expect(controlSimulation(emptySimulation(), "ACTIVE", start).status).toBe("STOPPED");
  });
  it("admits genuine fresh pre-outcome paper_auto once per model and period", () => {
    const s = advanceSimulation(
      session(),
      [prediction(), prediction({ id: "duplicate" })],
      [model],
      start + 2000,
    );
    expect(s.entries).toHaveLength(1);
    expect(advanceSimulation(s, [prediction()], [model], start + 3000).entries).toHaveLength(1);
    expect(s.entries[0]?.executed).toBe("2026-11-26T00:00:32.000Z");
  });
  it("rejects stale predictions at or after period completion", () => {
    expect(
      advanceSimulation(session(), [prediction()], [model], start + 30000).entries,
    ).toHaveLength(0);
  });
  it("never retrospectively executes known outcomes", () => {
    expect(
      advanceSimulation(
        session(),
        [prediction({ actual_number: 7, actual_size: "big" })],
        [model],
        start + 2000,
      ).entries,
    ).toHaveLength(0);
  });
  it("does not backfill predictions issued before Start", () => {
    expect(
      advanceSimulation(
        { ...session(), started: new Date(start + 1500).toISOString() },
        [prediction()],
        [model],
        start + 2000,
      ).entries,
    ).toHaveLength(0);
  });
  it("rejects future issuance, invalid periods, missing history and invalid signals", () => {
    for (const patch of [
      { issued_at_utc: new Date(start + 5000).toISOString() },
      { period_number: "invalid" },
      { data_through_period: "20261126100052880" },
      { predicted_size: "invalid" },
      { abstained: true },
      { run_mode: "historical" },
    ]) {
      expect(
        advanceSimulation(session(), [prediction(patch)], [model], start + 2000).entries,
      ).toHaveLength(0);
    }
  });
  it("resolves HIT and MISS using matching actual recorded digits exactly once", () => {
    const pending = advanceSimulation(session(), [prediction()], [model], start + 2000);
    const hit = resolve(pending, true),
      miss = resolve(pending, false);
    expect(hit.entries[0]?.status).toBe("HIT");
    expect(miss.entries[0]?.status).toBe("MISS");
    expect(virtualAccount(resolve(hit, true)).balance).toBe(107);
  });
  it("rejects inconsistent outcome data instead of inventing settlement", () => {
    const pending = advanceSimulation(session(), [prediction()], [model], start + 2000);
    const result = advanceSimulation(
      pending,
      [
        prediction({
          actual_number: 7,
          actual_size: "small",
          hit: true,
          resolved_at_utc: new Date(start + 31000).toISOString(),
        }),
      ],
      [model],
      start + 32000,
    );
    expect(result.entries[0]?.status).toBe("PENDING");
    expect(result.error).toContain("rejected");
  });
  it("Pause and Stop prevent admission while Emergency Stop also freezes settlement", () => {
    for (const status of ["PAUSED", "STOPPED"] as const)
      expect(
        advanceSimulation({ ...session(), status }, [prediction()], [model], start + 2000).entries,
      ).toHaveLength(0);
    const pending = advanceSimulation(session(), [prediction()], [model], start + 2000);
    const halted = controlSimulation(pending, "EMERGENCY_STOP", start + 3000);
    expect(resolve(halted, true)).toEqual(halted);
    expect(
      resolve(controlSimulation(halted, "ACTIVE", start + 31000), true).entries[0]?.status,
    ).toBe("HIT");
  });
  it("uses explicit total-win-return and per-execution deduction and computes drawdown", () => {
    expect(profitFor(true, settings)).toBe(7);
    expect(profitFor(false, settings)).toBe(-11);
    const pending = advanceSimulation(session(), [prediction()], [model], start + 2000);
    const account = virtualAccount(resolve(pending, false));
    expect(account.balance).toBe(89);
    expect(account.profit).toBe(-11);
    expect(account.drawdown).toBe(11);
    expect(account.history.map((h) => h.balance)).toEqual([100, 89]);
  });
  it("reserves pending virtual funds to prevent overspending", () => {
    const result = advanceSimulation(
      { ...session(), settings: { ...settings, opening: 15 } },
      [prediction(), prediction({ id: "second", model_id: "wingo_30s_size_v2" })],
      [model, "wingo_30s_size_v2"],
      start + 2000,
    );
    expect(result.entries).toHaveLength(1);
    expect(virtualAccount(result).available).toBe(4);
  });
  it("rejects corrupted browser storage", () => {
    expect(simulationSchema.safeParse({ ...session(), entries: [{ stake: -1 }] }).success).toBe(
      false,
    );
  });
  it("does not mutate original predictions or research state", () => {
    const p = Object.freeze(prediction());
    const original = session();
    advanceSimulation(original, [p], [model], start + 2000);
    expect(original.entries).toHaveLength(0);
    expect(p.actual_number).toBeNull();
    expect(p.hit).toBeNull();
  });
});
