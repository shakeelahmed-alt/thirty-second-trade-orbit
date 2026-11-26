import { describe, expect, it } from "vitest";
import {
  ALL_MODELS_AUTO,
  ORIGINAL_EXECUTION_MODELS,
  modelExecutionStats,
  advanceSimulation,
  controlSimulation,
  emptySimulation,
  profitFor,
  simulationSchema,
  virtualAccount,
  withdrawVirtual,
  executionSynchronization,
  startVirtualSession,
  type Simulation,
} from "@/lib/research/paper-execution";
import type { PredictionEvidence } from "@/lib/research/metrics";

const model = "wingo_30s_size_v1";
const start = Date.parse("2026-11-26T00:00:30Z");
// Explicit test scenario only, not application defaults or provider rates.
const settings = {
  opening: 100,
  stake: 10,
  winReturn: 1.8,
  deduction: 1,
  modelId: null,
  profitTarget: null,
  lossLimit: null,
  durationMinutes: null,
};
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
  const allModels = [...ORIGINAL_EXECUTION_MODELS];
  const allSignals = () => allModels.map((model_id, i) => prediction({
    id: `all-${i}`, model_id, predicted_size: i % 2 === 0 ? "big" : "small",
  }));
  const startAll = (stake = 10) => startVirtualSession(
    { ...emptySimulation(), settings }, ALL_MODELS_AUTO, stake, allModels, start,
  );
  it("one START selects all six originals and retains the manually entered per-model amount", () => {
    const s = startAll(5);
    expect(s.status).toBe("ACTIVE");
    expect(s.settings?.modelId).toBe(ALL_MODELS_AUTO);
    const admitted = advanceSimulation(s, allSignals(), allModels, start + 2000);
    expect(admitted.entries.map((e) => e.model).sort()).toEqual([...allModels].sort());
    expect(admitted.entries.map((e) => e.stake)).toEqual([5, 5, 5, 5, 5, 5]);
    expect(admitted.entries.map((e) => e.prediction)).toEqual(["big", "small", "big", "small", "big", "small"]);
  });
  it("ALL mode never admits an additional model or starts with missing original configurations", () => {
    const s = advanceSimulation(startAll(), [...allSignals(), prediction({ id: "extra", model_id: "extra" })],
      [...allModels, "extra"], start + 2000);
    expect(s.entries).toHaveLength(6);
    expect(s.entries.some((e) => e.model === "extra")).toBe(false);
    expect(startVirtualSession({ ...emptySimulation(), settings }, ALL_MODELS_AUTO, 10,
      allModels.slice(0, 5), start).status).toBe("STOPPED");
  });
  it("ALL mode skips ABSTAIN independently while other models execute", () => {
    const rows = allSignals().map((p, i) => i === 0 ? { ...p, abstained: true } : p);
    const s = advanceSimulation(startAll(), rows, allModels, start + 2000);
    expect(s.entries).toHaveLength(5);
    expect(modelExecutionStats(s, model).skipped).toBe(1);
    expect(modelExecutionStats(s, model).pending).toBe(0);
  });
  it("skips OBSERVED results known from the genuine matched draw cache", () => {
    const s = advanceSimulation(startAll(), allSignals(), allModels, start + 2000,
      { "20261126100050002": { result_number: 7 } });
    expect(s.entries).toHaveLength(0);
    expect(s.skipped).toHaveLength(6);
  });
  it("ALL mode rejects stale and mismatched-period signals for every model", () => {
    expect(advanceSimulation(startAll(), allSignals(), allModels, start + 30000).entries).toHaveLength(0);
    const mismatched = allSignals().map((p) => ({ ...p, period_number: "20261126100050003" }));
    expect(advanceSimulation(startAll(), mismatched, allModels, start + 2000).entries).toHaveLength(0);
  });
  it("deduplicates every model-period across repeated background processing", () => {
    const rows = [...allSignals(), ...allSignals().map((p) => ({ ...p, id: `duplicate-${p.id}` }))];
    const admitted = advanceSimulation(startAll(), rows, allModels, start + 2000);
    expect(advanceSimulation(admitted, rows, allModels, start + 3000).entries).toHaveLength(6);
    expect(new Set(admitted.entries.map((e) => e.key)).size).toBe(6);
  });
  it("one STOP blocks every model in subsequent background ticks and resolves existing pending entries", () => {
    const stopped = controlSimulation(advanceSimulation(startAll(), allSignals(), allModels, start + 2000),
      "STOPPED", start + 3000);
    const newRows = allSignals().map((p) => ({ ...p, id: `next-${p.id}`,
      period_number: "20261126100050003", data_through_period: "20261126100050002",
      issued_at_utc: new Date(start + 31000).toISOString() }));
    const settledRows = allSignals().map((p) => ({ ...p, actual_number: 7, actual_size: "big",
      hit: p.predicted_size === "big", resolved_at_utc: new Date(start + 31000).toISOString() }));
    const settled = advanceSimulation(stopped, [...settledRows, ...newRows], allModels, start + 32000);
    expect(settled.status).toBe("STOPPED");
    expect(settled.entries).toHaveLength(6);
    expect(settled.entries.filter((e) => e.status === "PENDING")).toHaveLength(0);
    expect(settled.entries.filter((e) => e.status === "HIT")).toHaveLength(3);
    expect(settled.entries.filter((e) => e.status === "MISS")).toHaveLength(3);
    expect(advanceSimulation(settled, newRows, allModels, start + 33000).entries).toHaveLength(6);
    expect(modelExecutionStats(settled, model)).toMatchObject({ hits: 1, misses: 0, pending: 0, accuracy: 100, streak: 1, streakStatus: "HIT" });
    expect(modelExecutionStats(settled, "wingo_30s_size_v2")).toMatchObject({ hits: 0, misses: 1, pending: 0, accuracy: 0, streak: 1, streakStatus: "MISS" });
  });
  it("keeps model accuracy N/A until settlement and bounds streaks by missing periods and skips", () => {
    const pending = advanceSimulation(startAll(), allSignals(), allModels, start + 2000);
    expect(modelExecutionStats(pending, model)).toMatchObject({ hits: 0, misses: 0, pending: 1, accuracy: null });
    const entry = pending.entries.find((e) => e.model === model);
    if (!entry) throw new Error("Expected original model admission");
    const hit = { ...entry, status: "HIT" as const, profit: 7 };
    const second = { ...hit, key: `${model}:20261126100050003`, period: "20261126100050003" };
    const consecutive = { ...pending, entries: [hit, second] };
    expect(modelExecutionStats(consecutive, model).streak).toBe(2);
    expect(modelExecutionStats({ ...pending, entries: [hit, { ...second, period: "20261126100050004" }] }, model).streak).toBe(1);
    expect(modelExecutionStats({ ...consecutive, skipped: [{ key: `${model}:20261126100050004`, predictionId: "skip", time: new Date(start).toISOString(), reason: "Model abstained" }] }, model).streak).toBe(0);
  });
  it("blocks every withdrawal until pending executions have settled after STOP", () => {
    const stopped = controlSimulation(
      advanceSimulation(session(), [prediction()], [model], start + 2000),
      "STOPPED",
      start + 3000,
    );
    expect(
      withdrawVirtual(stopped, 1, start + 4000, "pending-withdrawal").withdrawals,
    ).toHaveLength(0);
    const settled = resolve(stopped, true);
    expect(settled.status).toBe("STOPPED");
    expect(settled.entries[0]?.status).toBe("HIT");
    expect(
      virtualAccount(withdrawVirtual(settled, 25, start + 33000, "settled-withdrawal")).balance,
    ).toBe(82);
  });
  it("records skipped selected-model opportunities once without counting old or other-model research", () => {
    const s = { ...session(), settings: { ...settings, modelId: model } };
    const records = [
      prediction({ abstained: true }),
      prediction({ id: "duplicate", abstained: true }),
      prediction({ id: "other-model", model_id: "other" }),
      prediction({
        id: "old",
        period_number: "20261126100050001",
        issued_at_utc: new Date(start - 1000).toISOString(),
      }),
    ];
    const advanced = advanceSimulation(s, records, [model, "other"], start + 2000);
    expect(advanced.skipped.map((e) => e.reason)).toEqual(["Model abstained"]);
    expect(advanceSimulation(advanced, records, [model], start + 3000).skipped).toHaveLength(1);
  });
  it("allows a manually entered stake between settled sessions without repricing prior executions", () => {
    const hit = resolve(advanceSimulation(session(), [prediction()], [model], start + 2000), true);
    const restarted = startVirtualSession(
      controlSimulation(hit, "STOPPED", start + 33000),
      model,
      20,
      [model],
      start + 34000,
    );
    expect(restarted.status).toBe("ACTIVE");
    expect(restarted.settings?.stake).toBe(20);
    expect(restarted.entries[0]?.stake).toBe(10);
    expect(virtualAccount(restarted).balance).toBe(107);
  });
  it("settles using the admitted execution amount rather than a changed current stake", () => {
    const pending = advanceSimulation(session(), [prediction()], [model], start + 2000);
    const settled = resolve({ ...pending, settings: { ...settings, stake: 20 } }, true);
    expect(settled.entries[0]?.profit).toBe(7);
    expect(virtualAccount(settled).balance).toBe(107);
  });
  it("does not restart or change stake while pending executions are settling", () => {
    const stopped = controlSimulation(
      advanceSimulation(session(), [prediction()], [model], start + 2000),
      "STOPPED",
      start + 3000,
    );
    const restarted = startVirtualSession(stopped, model, 20, [model], start + 4000);
    expect(restarted.status).toBe("STOPPED");
    expect(restarted.settings?.stake).toBe(10);
  });
  it("executes only the selected original model", () => {
    const s = { ...session(), settings: { ...settings, modelId: model } };
    expect(
      advanceSimulation(
        s,
        [prediction(), prediction({ id: "other", model_id: "wingo_30s_size_v2" })],
        [model, "wingo_30s_size_v2"],
        start + 2000,
      ).entries.map((e) => e.model),
    ).toEqual([model]);
  });
  it("stops at profit target without admitting another prediction", () => {
    const pending = advanceSimulation(
      { ...session(), settings: { ...settings, profitTarget: 7 } },
      [prediction()],
      [model],
      start + 2000,
    );
    const result = resolve(pending, true);
    expect(result.status).toBe("STOPPED");
    expect(result.stopReason).toBe("Profit target reached");
  });
  it("stops at maximum simulated loss", () => {
    const pending = advanceSimulation(
      { ...session(), settings: { ...settings, lossLimit: 11 } },
      [prediction()],
      [model],
      start + 2000,
    );
    expect(resolve(pending, false).stopReason).toBe("Maximum loss reached");
  });
  it("stops at the configured duration, including paused wall time", () => {
    const original = { ...session(), settings: { ...settings, durationMinutes: 1 } };
    const resumed = controlSimulation(
      controlSimulation(original, "PAUSED", start + 5000),
      "ACTIVE",
      start + 55000,
    );
    expect(resumed.started).toBe(original.started);
    expect(advanceSimulation(resumed, [], [model], start + 60000).stopReason).toBe(
      "Session duration reached",
    );
  });
  it("Disconnect freezes simulation and reports the reason", () => {
    const disconnected = controlSimulation(session(), "DISCONNECTED", start);
    expect(advanceSimulation(disconnected, [prediction()], [model], start + 2000)).toEqual(
      disconnected,
    );
    expect(disconnected.stopReason).toBe("Virtual desk disconnected");
  });
  it("only permits withdrawals while STOPPED and rejects overspending", () => {
    expect(withdrawVirtual(session(), 5, start, "w1").withdrawals).toHaveLength(0);
    const stopped = controlSimulation(session(), "STOPPED", start);
    expect(withdrawVirtual(stopped, 101, start, "w1").withdrawals).toHaveLength(0);
    const withdrawn = withdrawVirtual(stopped, 25, start, "w1");
    expect(virtualAccount(withdrawn).balance).toBe(75);
    expect(virtualAccount(withdrawn).profit).toBe(0);
    expect(virtualAccount(withdrawn).drawdown).toBe(0);
    expect(virtualAccount(withdrawn).history.at(-1)?.balance).toBe(75);
    expect(withdrawVirtual(withdrawn, 25, start, "w1").withdrawals).toHaveLength(1);
  });
  it("virtual withdrawal cannot consume pending reserved stakes", () => {
    const pending = controlSimulation(
      advanceSimulation(session(), [prediction()], [model], start + 2000),
      "STOPPED",
      start + 3000,
    );
    expect(withdrawVirtual(pending, 90, start + 4000, "w").withdrawals).toHaveLength(0);
  });
  it("derives current period and countdown while detecting mismatches and stale collection", () => {
    const sync = executionSynchronization(start + 1000, "20261126100050001", "20261126100050002");
    expect(sync.currentPeriod).toBe("20261126100050002");
    expect(sync.countdown).toBe(29);
    expect(sync.mismatch).toBe(false);
    expect(sync.connection).toBe("CONNECTED");
    expect(
      executionSynchronization(start + 150000, "20261126100050001", "20261126100050002").connection,
    ).toBe("STALE");
    expect(
      executionSynchronization(start + 31000, "20261126100050001", "20261126100050002").mismatch,
    ).toBe(true);
  });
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
