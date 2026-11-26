import { z } from "zod";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import type { PredictionEvidence } from "./metrics";

export const ALL_MODELS_AUTO = "ALL";
export const ORIGINAL_EXECUTION_MODELS = [
  "wingo_30s_size_v1",
  "wingo_30s_size_v2",
  "wingo_30s_size_lut_agree_v0",
  "wingo_30s_size_lut_rolling_v0",
  "wingo_30s_size_accuracy_champion",
  "wingo_30s_size_bayesian_order_mixture_v0",
] as const;

export const simulationSettingsSchema = z.object({
  opening: z.number().finite().nonnegative(),
  stake: z.number().finite().positive(),
  winReturn: z.number().finite().nonnegative(),
  deduction: z.number().finite().nonnegative(),
  modelId: z.string().nullable().default(null),
  profitTarget: z.number().finite().positive().nullable().default(null),
  lossLimit: z.number().finite().positive().nullable().default(null),
  durationMinutes: z.number().finite().positive().nullable().default(null),
});
export type SimulationSettings = z.infer<typeof simulationSettingsSchema>;
const executionSchema = z.object({
  key: z.string(),
  predictionId: z.string(),
  model: z.string(),
  period: z.string(),
  prediction: z.enum(["big", "small"]),
  issued: z.string(),
  executed: z.string(),
  stake: z.number().finite().positive(),
  status: z.enum(["PENDING", "HIT", "MISS"]),
  actual: z.number().int().min(0).max(9).nullable(),
  settled: z.string().nullable(),
  profit: z.number().finite().nullable(),
});
export const simulationSchema = z.object({
  version: z.literal(1),
  status: z.enum(["STOPPED", "ACTIVE", "PAUSED", "EMERGENCY_STOP", "DISCONNECTED"]),
  settings: simulationSettingsSchema.nullable(),
  entries: z.array(executionSchema),
  started: z.string().nullable(),
  error: z.string().nullable(),
  stopReason: z.string().nullable().default(null),
  admissionSince: z.string().nullable().default(null),
  withdrawals: z
    .array(
      z.object({
        id: z.string(),
        time: z.string(),
        amount: z.number().finite().positive(),
        status: z.literal("VIRTUAL_COMPLETED"),
      }),
    )
    .default([]),
  skipped: z
    .array(
      z.object({
        key: z.string(),
        predictionId: z.string(),
        time: z.string(),
        reason: z.string(),
      }),
    )
    .default([]),
});
export type Simulation = z.infer<typeof simulationSchema>;
export type VirtualExecution = z.infer<typeof executionSchema>;
export const emptySimulation = (): Simulation => ({
  version: 1,
  status: "STOPPED",
  settings: null,
  entries: [],
  started: null,
  error: null,
  stopReason: null,
  admissionSince: null,
  withdrawals: [],
  skipped: [],
});

export function executionSynchronization(
  now: number,
  lastPeriod: string | null,
  predictionPeriod: string | null,
) {
  const day = new Date(now).toISOString().slice(0, 10).replaceAll("-", "");
  const seq = Math.floor((now % 86400000) / 30000) + 1;
  const currentPeriod = `${day}10005${String(seq).padStart(4, "0")}`;
  const last = lastPeriod ? parseWinGoPeriod(lastPeriod) : null;
  const lag = last ? now - last.endTimeMs : null;
  return {
    currentPeriod,
    countdown: Math.ceil((30000 - (now % 30000)) / 1000),
    connection:
      lag === null ? "UNKNOWN" : lag < 0 ? "INVALID" : lag > 120000 ? "STALE" : "CONNECTED",
    mismatch: predictionPeriod !== null && predictionPeriod !== currentPeriod,
  };
}

// Total return includes the returned stake. Deductions apply to every settled execution.
export function profitFor(hit: boolean, settings: SimulationSettings): number {
  return (
    Math.round((settings.stake * (hit ? settings.winReturn - 1 : -1) - settings.deduction) * 100) /
    100
  );
}

export function virtualAccount(s: Simulation) {
  const opening = s.settings?.opening ?? null;
  let balance = opening ?? 0,
    peak = balance,
    drawdown = 0;
  const history = [{ time: s.started, balance }];
  const events = [
    ...s.entries
      .filter((e) => e.profit !== null)
      .map((e) => ({ time: e.settled, delta: e.profit ?? 0, key: e.key, trade: true })),
    ...s.withdrawals.map((w) => ({ time: w.time, delta: -w.amount, key: w.id, trade: false })),
  ].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? "") || a.key.localeCompare(b.key));
  let tradingBalance = balance;
  for (const e of events) {
    balance = Math.round((balance + e.delta) * 100) / 100;
    if (e.trade) tradingBalance = Math.round((tradingBalance + e.delta) * 100) / 100;
    peak = Math.max(peak, tradingBalance);
    drawdown = Math.max(drawdown, peak - tradingBalance);
    history.push({ time: e.time, balance });
  }
  const withdrawn = s.withdrawals.reduce((n, w) => n + w.amount, 0);
  const reserved = s.entries
    .filter((e) => e.status === "PENDING")
    .reduce((n, e) => n + e.stake + (s.settings?.deduction ?? 0), 0);
  return {
    opening,
    balance: opening === null ? null : balance,
    profit: opening === null ? null : balance + withdrawn - opening,
    drawdown: opening === null ? null : Math.round(drawdown * 100) / 100,
    available: balance - reserved,
    withdrawn,
    history,
    wins: s.entries.filter((e) => e.status === "HIT").length,
    losses: s.entries.filter((e) => e.status === "MISS").length,
  };
}

export function controlSimulation(
  s: Simulation,
  status: Simulation["status"],
  now: number,
): Simulation {
  if (status === "ACTIVE" && !s.settings)
    return { ...s, error: "Configure explicit virtual assumptions before starting." };
  return {
    ...s,
    status,
    started: status === "ACTIVE" && s.status !== "PAUSED" ? new Date(now).toISOString() : s.started,
    admissionSince: status === "ACTIVE" ? new Date(now).toISOString() : s.admissionSince,
    stopReason:
      status === "ACTIVE"
        ? null
        : status === "DISCONNECTED"
          ? "Virtual desk disconnected"
          : status === "EMERGENCY_STOP"
            ? "Operator emergency stop"
            : `Operator ${status.toLowerCase()}`,
    error: null,
  };
}

export function withdrawVirtual(
  s: Simulation,
  amount: number,
  now: number,
  id: string,
): Simulation {
  if (s.status !== "STOPPED" || !s.settings)
    return { ...s, error: "Stop simulation before virtual withdrawal." };
  if (s.entries.some((e) => e.status === "PENDING"))
    return {
      ...s,
      error: "Wait for all pending simulated executions to settle before withdrawal.",
    };
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    Math.abs(Math.round(amount * 100) - amount * 100) > 1e-8 ||
    amount > virtualAccount(s).available
  )
    return {
      ...s,
      error:
        "Withdrawal must be positive, within available virtual funds, and at most two decimals.",
    };
  if (s.withdrawals.some((w) => w.id === id)) return s;
  return {
    ...s,
    withdrawals: [
      ...s.withdrawals,
      { id, amount, time: new Date(now).toISOString(), status: "VIRTUAL_COMPLETED" },
    ],
    error: null,
  };
}

export function advanceSimulation(
  s: Simulation,
  records: PredictionEvidence[],
  models: string[],
  now: number,
  knownOutcomes: Record<string, unknown> = {},
): Simulation {
  if (s.status === "EMERGENCY_STOP" || s.status === "DISCONNECTED" || !s.settings) return s;
  const settings = s.settings;
  const byId = new Map(records.map((p) => [p.id, p]));
  const nowIso = new Date(now).toISOString();
  let error: string | null = null;
  // Settlement only reads the exact prediction admitted before its outcome; no retrospective trades.
  const entries = s.entries.map((e): VirtualExecution => {
    if (e.status !== "PENDING") return e;
    const p = byId.get(e.predictionId);
    if (!p?.resolved_at_utc) return e;
    const n = p.actual_number;
    const end = parseWinGoPeriod(e.period)?.endTimeMs;
    const size = typeof n === "number" && n >= 5 ? "big" : "small";
    const hit = size === e.prediction;
    if (
      p.period_number !== e.period ||
      p.model_id !== e.model ||
      p.predicted_size !== e.prediction ||
      !Number.isInteger(n) ||
      n === null ||
      n === undefined ||
      n < 0 ||
      n > 9 ||
      p.actual_size !== size ||
      p.hit !== hit ||
      end === undefined ||
      now < end ||
      !Number.isFinite(Date.parse(p.resolved_at_utc)) ||
      Date.parse(p.resolved_at_utc) < end ||
      Date.parse(p.resolved_at_utc) > now
    ) {
      error = "Invalid or inconsistent recorded outcome rejected; virtual settlement withheld.";
      return e;
    }
    return {
      ...e,
      status: hit ? "HIT" : "MISS",
      actual: n,
      settled: nowIso,
      profit: profitFor(hit, { ...settings, stake: e.stake }),
    };
  });
  if (s.status !== "ACTIVE") return { ...s, entries, error };
  const account = virtualAccount({ ...s, entries });
  const stopReason =
    settings.profitTarget !== null && (account.profit ?? 0) >= settings.profitTarget
      ? "Profit target reached"
      : settings.lossLimit !== null && (account.profit ?? 0) <= -settings.lossLimit
        ? "Maximum loss reached"
        : settings.durationMinutes !== null &&
            s.started &&
            now - Date.parse(s.started) >= settings.durationMinutes * 60000
          ? "Session duration reached"
          : null;
  if (stopReason) return { ...s, entries, status: "STOPPED", stopReason, error };
  const seen = new Set(entries.map((e) => e.key));
  const skipped = [...s.skipped];
  const skippedKeys = new Set(skipped.map((e) => e.key));
  const candidates = [...records].sort(
    (a, b) => a.issued_at_utc.localeCompare(b.issued_at_utc) || a.id.localeCompare(b.id),
  );
  const candidateKeys = new Set<string>();
  for (const p of candidates) {
    if (p.run_mode !== "paper_auto") continue;
    const key = `${p.model_id}:${p.period_number}`;
    if (candidateKeys.has(key)) continue;
    candidateKeys.add(key);
    if (seen.has(key) || skippedKeys.has(key) || !models.includes(p.model_id)) continue;
    if (settings.modelId === ALL_MODELS_AUTO) {
      if (!ORIGINAL_EXECUTION_MODELS.some((id) => id === p.model_id)) continue;
    } else if (settings.modelId && p.model_id !== settings.modelId) continue;
    const period = parseWinGoPeriod(p.period_number),
      through = p.data_through_period ? parseWinGoPeriod(p.data_through_period) : null;
    const issued = Date.parse(p.issued_at_utc);
    // Count only this session's selected-model opportunities, never old research history.
    if (
      !Number.isFinite(issued) ||
      issued > now ||
      issued < Date.parse(s.admissionSince ?? s.started ?? nowIso)
    )
      continue;
    const skip = (reason: string) => {
      skipped.push({ key, predictionId: p.id, time: nowIso, reason });
      skippedKeys.add(key);
    };
    if (
      !period ||
      !through ||
      through.endTimeMs !== period.startTimeMs ||
      !Number.isFinite(issued) ||
      issued < period.startTimeMs ||
      issued >= period.endTimeMs ||
      issued > now ||
      issued < Date.parse(s.admissionSince ?? s.started ?? nowIso) ||
      now >= period.endTimeMs ||
      now < period.startTimeMs ||
      knownOutcomes[p.period_number] != null ||
      p.resolved_at_utc ||
      p.actual_number != null ||
      p.actual_size != null ||
      p.hit !== null ||
      p.abstained ||
      (p.predicted_size !== "big" && p.predicted_size !== "small")
    ) {
      skip(p.abstained ? "Model abstained" : "Invalid, stale or already-known prediction");
      continue;
    }
    if (virtualAccount({ ...s, entries }).available < settings.stake + settings.deduction) {
      error = "Insufficient available virtual funds; execution skipped.";
      skip("Insufficient available virtual funds");
      continue;
    }
    entries.push({
      key,
      predictionId: p.id,
      model: p.model_id,
      period: p.period_number,
      prediction: p.predicted_size,
      issued: p.issued_at_utc,
      executed: nowIso,
      stake: settings.stake,
      status: "PENDING",
      actual: null,
      settled: null,
      profit: null,
    });
    seen.add(key);
  }
  return { ...s, entries, skipped, error };
}

// Model/stake may change only between settled sessions; prior entries retain their own stake.
export function startVirtualSession(
  s: Simulation,
  modelId: string,
  stake: number,
  models: string[],
  now: number,
): Simulation {
  if (!s.settings) return { ...s, error: "Set virtual account assumptions before starting." };
  if (s.status === "ACTIVE" || s.entries.some((e) => e.status === "PENDING"))
    return { ...s, error: "Stop and settle pending executions before starting another session." };
  if (
    (modelId === ALL_MODELS_AUTO
      ? !ORIGINAL_EXECUTION_MODELS.every((id) => models.includes(id))
      : !models.includes(modelId)) ||
    !Number.isFinite(stake) ||
    stake <= 0 ||
    Math.abs(Math.round(stake * 100) - stake * 100) > 1e-8
  )
    return {
      ...s,
      error: "Choose an existing model and a positive amount with at most two decimals.",
    };
  const required = (stake + s.settings.deduction) *
    (modelId === ALL_MODELS_AUTO ? ORIGINAL_EXECUTION_MODELS.length : 1);
  if (virtualAccount(s).available < required)
    return { ...s, error: "Insufficient available virtual funds." };
  return controlSimulation({ ...s, settings: { ...s.settings, modelId, stake } }, "ACTIVE", now);
}

// Statistics use only admitted executions, not retrospective research outcomes.
export function modelExecutionStats(s: Simulation, modelId: string) {
  const entries = s.entries.filter((e) => e.model === modelId);
  const skipped = s.skipped.filter((e) => e.key.startsWith(`${modelId}:`));
  const hits = entries.filter((e) => e.status === "HIT").length;
  const misses = entries.filter((e) => e.status === "MISS").length;
  const events = [
    ...entries.map((e) => ({ period: e.period, status: e.status as string })),
    ...skipped.map((e) => ({ period: e.key.slice(modelId.length + 1), status: "SKIPPED" })),
  ].sort((a, b) => a.period.localeCompare(b.period));
  let streak = 0;
  let streakStatus: "HIT" | "MISS" | null = null;
  let previousEnd: number | null = null;
  for (const e of events) {
    const period = parseWinGoPeriod(e.period);
    if (!period || (e.status !== "HIT" && e.status !== "MISS")) {
      streak = 0;
      streakStatus = null;
      previousEnd = null;
      continue;
    }
    streak = previousEnd === period.startTimeMs && streakStatus === e.status ? streak + 1 : 1;
    streakStatus = e.status;
    previousEnd = period.endTimeMs;
  }
  return {
    hits, misses,
    pending: entries.filter((e) => e.status === "PENDING").length,
    skipped: skipped.length,
    accuracy: hits + misses > 0 ? (hits / (hits + misses)) * 100 : null,
    streak, streakStatus,
    profit: entries.reduce((sum, e) => sum + (e.profit ?? 0), 0),
  };
}
