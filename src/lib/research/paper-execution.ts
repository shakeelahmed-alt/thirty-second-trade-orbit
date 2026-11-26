import { z } from "zod";
import { parseWinGoPeriod } from "@/lib/live-ingestion";
import type { PredictionEvidence } from "./metrics";

export const simulationSettingsSchema = z.object({
  opening: z.number().finite().nonnegative(),
  stake: z.number().finite().positive(),
  winReturn: z.number().finite().nonnegative(),
  deduction: z.number().finite().nonnegative(),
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
  status: z.enum(["STOPPED", "ACTIVE", "PAUSED", "EMERGENCY_STOP"]),
  settings: simulationSettingsSchema.nullable(),
  entries: z.array(executionSchema),
  started: z.string().nullable(),
  error: z.string().nullable(),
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
});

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
  for (const e of [...s.entries]
    .filter((e) => e.profit !== null)
    .sort(
      (a, b) => (a.settled ?? "").localeCompare(b.settled ?? "") || a.key.localeCompare(b.key),
    )) {
    balance = Math.round((balance + (e.profit ?? 0)) * 100) / 100;
    peak = Math.max(peak, balance);
    drawdown = Math.max(drawdown, peak - balance);
    history.push({ time: e.settled, balance });
  }
  const reserved = s.entries
    .filter((e) => e.status === "PENDING")
    .reduce((n, e) => n + e.stake + (s.settings?.deduction ?? 0), 0);
  return {
    opening,
    balance: opening === null ? null : balance,
    profit: opening === null ? null : balance - opening,
    drawdown: opening === null ? null : Math.round(drawdown * 100) / 100,
    available: balance - reserved,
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
    started: status === "ACTIVE" ? new Date(now).toISOString() : s.started,
    error: null,
  };
}

export function advanceSimulation(
  s: Simulation,
  records: PredictionEvidence[],
  models: string[],
  now: number,
): Simulation {
  if (s.status === "EMERGENCY_STOP" || !s.settings) return s;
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
      profit: profitFor(hit, settings),
    };
  });
  if (s.status !== "ACTIVE") return { ...s, entries, error };
  const seen = new Set(entries.map((e) => e.key));
  const candidates = [...records].sort(
    (a, b) => a.issued_at_utc.localeCompare(b.issued_at_utc) || a.id.localeCompare(b.id),
  );
  const candidateKeys = new Set<string>();
  for (const p of candidates) {
    if (p.run_mode !== "paper_auto") continue;
    const key = `${p.model_id}:${p.period_number}`;
    if (candidateKeys.has(key)) continue;
    candidateKeys.add(key);
    if (p.run_mode !== "paper_auto" || seen.has(key) || !models.includes(p.model_id)) continue;
    const period = parseWinGoPeriod(p.period_number),
      through = p.data_through_period ? parseWinGoPeriod(p.data_through_period) : null;
    const issued = Date.parse(p.issued_at_utc);
    if (
      !period ||
      !through ||
      through.endTimeMs !== period.startTimeMs ||
      !Number.isFinite(issued) ||
      issued < period.startTimeMs ||
      issued >= period.endTimeMs ||
      issued > now ||
      issued < Date.parse(s.started ?? nowIso) ||
      now >= period.endTimeMs ||
      p.resolved_at_utc ||
      p.actual_number != null ||
      p.actual_size != null ||
      p.hit !== null ||
      p.abstained ||
      (p.predicted_size !== "big" && p.predicted_size !== "small")
    )
      continue;
    if (virtualAccount({ ...s, entries }).available < settings.stake + settings.deduction) {
      error = "Insufficient available virtual funds; execution skipped.";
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
  return { ...s, entries, error };
}
