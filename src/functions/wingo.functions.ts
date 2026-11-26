import { createServerFn } from "@tanstack/react-start";
import { assertResearchOnlySettings, deriveSystemHealth } from "@/lib/system-health";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import { updateAccuracyChampionState } from "@/lib/models/accuracy-champion";
import { signLotteryPayload, toBetContent } from "@/lib/models/basant-sign";
import { updateBayesianState } from "@/lib/models/bayesian";
import {
  detectPeriodGap,
  nextPeriodNumber,
  predictWithModel,
  validateAccuracyChampionState,
  validateBayesianState,
  validateLutPayload,
  validateMarkovConfig,
  type ModelRecord,
} from "@/lib/models/engine";
import { updateLutState } from "@/lib/models/lut";
import { runMarkovWalkForward } from "@/lib/models/markov";
import { computePendingResolution } from "@/lib/research/paper-eval";
import {
  ARCHIVE_LAST_PERIOD,
  DOCUMENTED_AUDIT_GAP_PERIODS,
  fetchPublicOutcomes,
} from "@/lib/live-ingestion";
import {
  computeDatabaseGapSummary,
  runPublicOutcomeIngestion,
} from "@/functions/live-ingestion.helpers";
import {
  colorOfDigit,
  sizeOf,
  type DrawRow,
  type ModelFamily,
  type ModelSignal,
  type SizeLabel,
} from "@/lib/models/types";

/** Verify caller holds operator or admin role via user-scoped RLS client (never supabaseAdmin). */
async function hasOperatorAccess(supabase: SupabaseClient<Database>, userId: string): Promise<boolean> {
  const [opRes, admRes] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "operator" }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
  ]);
  return Boolean(opRes.data || admRes.data);
}

function mapDrawRow(row: {
  period_number: string;
  result_number: number;
  color: string;
  size: string;
  drawn_at: string | null;
}): DrawRow {
  return {
    period_number: row.period_number,
    result_number: row.result_number,
    color: row.color,
    size: row.size === "big" ? "big" : "small",
    drawn_at: row.drawn_at,
  };
}

function toModelRecord(row: Database["public"]["Tables"]["model_configs"]["Row"]): ModelRecord {
  return {
    model_id: row.model_id,
    display_name: row.display_name,
    family: row.family as ModelFamily,
    status: row.status,
    online_update: row.online_update,
    config_json: (row.config_json ?? {}) as Record<string, unknown>,
    state_json: row.state_json,
    watermark_period: row.watermark_period,
    n_rolling_updates: row.n_rolling_updates,
    cumulative_hits: row.cumulative_hits,
    cumulative_bets: row.cumulative_bets,
    cumulative_abstains: row.cumulative_abstains,
  };
}

export const getDashboardSnapshot = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase: sb, userId } = context;
    const authorized = await hasOperatorAccess(sb, userId);
    if (!authorized) {
      return {
        authorized: false as const,
        latestPeriod: "0",
        nextPeriod: "0",
        totalDraws: 0,
        totalHourlyRuns: 0,
        latestDraws: [] as DrawRow[],
        models: [],
        signals: [] as ModelSignal[],
        recentPredictions: [],
        hasLiveBasantSecret: false,
      };
    }

    const [modelsRes, drawsRes, predsRes, drawCountRes, runsCountRes] = await Promise.all([
      sb.from("model_configs").select("*").order("cumulative_bets", { ascending: false }),
      sb
        .from("draws")
        .select("period_number,result_number,color,size,drawn_at")
        .order("period_number", { ascending: false })
        .limit(1050),
      sb
        .from("predictions")
        .select(
          "prediction_id,model_id,run_mode,period_number,issued_at_utc,predicted_size,candidate_size,abstained,edge,confidence,agreement,votes,rule,actual_number,actual_size,hit,resolved_at_utc",
        )
        .order("issued_at_utc", { ascending: false })
        .limit(25),
      sb.from("draws").select("id", { count: "exact", head: true }),
      sb.from("hourly_runs").select("id", { count: "exact", head: true }),
    ]);

    if (modelsRes.error) throw new Error(modelsRes.error.message);
    if (drawsRes.error) throw new Error(drawsRes.error.message);

    const sortedDraws = [...(drawsRes.data ?? [])].reverse().map(mapDrawRow);
    const latestDraws = (drawsRes.data ?? []).slice(0, 24).map(mapDrawRow);
    const rawModels = modelsRes.data ?? [];

    const signals: ModelSignal[] = rawModels.map((m) =>
      predictWithModel(toModelRecord(m), sortedDraws),
    );

    const models = rawModels.map((m) => ({
      model_id: m.model_id,
      display_name: m.display_name,
      family: m.family as ModelFamily,
      status: m.status,
      online_update: m.online_update,
      watermark_period: m.watermark_period,
      n_rolling_updates: m.n_rolling_updates,
      cumulative_hits: m.cumulative_hits,
      cumulative_bets: m.cumulative_bets,
      cumulative_abstains: m.cumulative_abstains,
      updated_at: m.updated_at,
    }));

    const latestPeriod = latestDraws[0]?.period_number ?? "0";
    return {
      authorized: true as const,
      latestPeriod,
      nextPeriod: nextPeriodNumber(latestPeriod),
      totalDraws: drawCountRes.count ?? sortedDraws.length,
      totalHourlyRuns: runsCountRes.count ?? 0,
      latestDraws,
      models,
      signals,
      recentPredictions: predsRes.data ?? [],
      hasLiveBasantSecret: false,
    };
  });

export const getHourlyRunsData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase: sb, userId } = context;
    if (!(await hasOperatorAccess(sb, userId))) {
      return { authorized: false as const, runs: [] };
    }
    const { data, error } = await sb
      .from("hourly_runs")
      .select("*")
      .order("hour_local", { ascending: true })
      .limit(1000);
    if (error) throw new Error(error.message);
    return { authorized: true as const, runs: data ?? [] };
  });

export const getDrawsAndResearch = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (
      input:
        | { search?: string | undefined; size?: string | undefined; limit?: number | undefined }
        | undefined,
    ) => input ?? {},
  )
  .handler(async ({ data, context }) => {
    const { supabase: sb, userId } = context;
    if (!(await hasOperatorAccess(sb, userId))) {
      return { authorized: false as const, totalDraws: 0, draws: [], reports: [] };
    }
    let q = sb
      .from("draws")
      .select("period_number,result_number,color,size,source,drawn_at,created_at")
      .order("period_number", { ascending: false })
      .limit(Math.min(Math.max(data.limit ?? 120, 20), 300));

    if (data.size === "big" || data.size === "small") {
      q = q.eq("size", data.size);
    }
    if (data.search && data.search.trim()) {
      q = q.ilike("period_number", `%${data.search.trim()}%`);
    }

    const [drawsRes, reportsRes, countRes] = await Promise.all([
      q,
      sb.from("eval_reports").select("*").order("created_at", { ascending: false }),
      sb.from("draws").select("id", { count: "exact", head: true }),
    ]);

    if (drawsRes.error) throw new Error(drawsRes.error.message);
    if (reportsRes.error) throw new Error(reportsRes.error.message);

    return {
      authorized: true as const,
      totalDraws: countRes.count ?? 0,
      draws: drawsRes.data ?? [],
      reports: reportsRes.data ?? [],
    };
  });

export const fetchLiveDrawClock = createServerFn({ method: "GET" }).handler(async () => {
  const drawBase = process.env["LOTTERY_DRAW_BASE"] ?? "https://draw.ar-lottery01.com";
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const [res, outcomes] = await Promise.all([
      fetch(`${drawBase}/WinGo/WinGo_30S.json?ts=${Date.now()}`, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (compatible; WinGoQuantDesk/1.0; +research-only)",
        },
      }),
      fetchPublicOutcomes({ primaryBase: drawBase }),
    ]);
    clearTimeout(timer);
    if (!res.ok) {
      return { reachable: false as const, error: `Upstream returned ${res.status}`, clock: null };
    }
    const payload = (await res.json()) as {
      gameCode?: string;
      current?: { issueNumber?: string; endTime?: number; startTime?: number };
      next?: { issueNumber?: string; startTime?: number; endTime?: number };
      last?: { issueNumber?: string; number?: string | number };
    };
    const latestOutcome = outcomes.records[outcomes.records.length - 1];
    if (latestOutcome) {
      payload.last = {
        issueNumber: latestOutcome.period_number,
        number: latestOutcome.result_number,
      };
    }
    return { reachable: true as const, error: null, clock: payload };
  } catch (err) {
    return {
      reachable: false as const,
      error: err instanceof Error ? err.message : "Clock unreachable",
      clock: null,
    };
  }
});

export const getLiveDataStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase: sb, userId } = context;
    if (!(await hasOperatorAccess(sb, userId))) {
      return { authorized: false as const };
    }

    const drawBase = process.env["LOTTERY_DRAW_BASE"] ?? "https://draw.ar-lottery01.com";
    const [probe, lastSuccessRes, recentLogsRes, scheduledRes] = await Promise.all([
      fetchPublicOutcomes({ primaryBase: drawBase }),
      sb
        .from("data_ingestion_logs")
        .select(
          "synced_at,trigger_source,connection_status,endpoint_used,latency_ms,inserted_count,duplicate_count,conflict_count,rejected_count,error_message",
        )
        .in("connection_status", ["connected", "degraded"])
        .is("error_message", null)
        .eq("conflict_count", 0)
        .order("synced_at", { ascending: false })
        .limit(1),
      sb.from("data_ingestion_logs")
        .select("connection_status,error_message,conflict_count,rejected_count")
        .gte("synced_at", new Date(Date.now() - 3_600_000).toISOString())
        .limit(1000),
      sb.from("data_ingestion_logs")
        .select("synced_at")
        .eq("trigger_source", "scheduled_tick")
        .is("error_message", null)
        .eq("conflict_count", 0)
        .neq("connection_status", "offline")
        .order("synced_at", { ascending: false }).limit(1),
    ]);
    if (lastSuccessRes.error) throw new Error(lastSuccessRes.error.message);
    if (recentLogsRes.error) throw new Error(recentLogsRes.error.message);
    if (scheduledRes.error) throw new Error(scheduledRes.error.message);

    const upstreamLatest = probe.records[probe.records.length - 1] ?? null;
    const gap = await computeDatabaseGapSummary(sb, upstreamLatest?.period_number ?? null);
    const lastLog = lastSuccessRes.data?.[0] ?? null;

    const latestCompleted = gap.latestDbDraw;
    return {
      authorized: true as const,
      databaseStatus: "connected" as const,
      lastScheduledSyncAt: scheduledRes.data?.[0]?.synced_at ?? null,
      ...deriveSystemHealth({
        nowMs: Date.now(),
        latestDrawnAt: latestCompleted?.drawn_at ?? null,
        lastScheduledAt: scheduledRes.data?.[0]?.synced_at ?? null,
        recentFailureCount: (recentLogsRes.data ?? []).filter((log) =>
          log.connection_status === "offline" || log.error_message || log.conflict_count > 0 || log.rejected_count > 0,
        ).length,
      }),
      connectionStatus: probe.connectionStatus,
      endpointUsed: probe.endpointUsed,
      latencyMs: probe.latencyMs,
      error: probe.error,
      latestCompletedPeriod: latestCompleted?.period_number ?? null,
      latestWinningNumber: latestCompleted?.result_number ?? null,
      latestSize: latestCompleted?.size ?? null,
      latestColor: latestCompleted?.color ?? null,
      latestDrawnAt: latestCompleted?.drawn_at ?? null,
      latestSource: latestCompleted?.source ?? null,
      upstreamLatestPeriod: upstreamLatest?.period_number ?? null,
      upstreamLatestNumber: upstreamLatest?.result_number ?? null,
      upstreamLatestSize: upstreamLatest?.size ?? null,
      upstreamLatestColor: upstreamLatest?.color ?? null,
      upstreamLatestDrawnAt: upstreamLatest?.drawn_at ?? null,
      upstreamLagPeriods: gap.upstreamLagPeriods,
      lastSuccessfulSyncAt: lastLog?.synced_at ?? null,
      lastSyncTrigger: lastLog?.trigger_source ?? null,
      lastSyncInserted: lastLog?.inserted_count ?? 0,
      lastSyncDuplicates: lastLog?.duplicate_count ?? 0,
      lastSyncConflicts: lastLog?.conflict_count ?? 0,
      missingPeriodsTotal: gap.missingPeriodsTotal,
      historicalGapCount: gap.historicalGapCount,
      documentedAuditGapBaseline: DOCUMENTED_AUDIT_GAP_PERIODS,
      archiveLastPeriod: ARCHIVE_LAST_PERIOD,
      firstLivePeriod: gap.firstLivePeriod,
      liveGapCount: gap.liveGapCount,
      totalStoredRecords: gap.totalStoredRecords,
      archiveRecordCount: gap.archiveRecordCount,
      liveIngestedRecordCount: gap.liveIngestedRecordCount,
      livePredictionSchedulingEnabled: false as const,
      realMoneyExecutionEnabled: false as const,
    };
  });

export const syncPublicOutcomesNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase: sb, userId } = context;
    if (!(await hasOperatorAccess(sb, userId))) {
      throw new Error("Operator or admin role is required to synchronize public outcomes.");
    }
    const drawBase = process.env["LOTTERY_DRAW_BASE"] ?? "https://draw.ar-lottery01.com";
    return runPublicOutcomeIngestion(sb, {
      triggerSource: "operator_manual_sync",
      drawBase,
    });
  });

const recordDrawSchema = z.object({
  period_number: z.string().trim().min(6).max(32).regex(/^\d+$/, "Period must be digits only"),
  result_number: z.number().int().min(0).max(9),
  color: z.string().trim().min(1).optional(),
  source: z.string().trim().default("operator_manual"),
});

export const recordDrawAndResolve = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => recordDrawSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!(await hasOperatorAccess(supabase, userId))) {
      throw new Error("Operator or admin role is required to record draws.");
    }
    const size: SizeLabel = sizeOf(data.result_number);
    const color = data.color ?? colorOfDigit(data.result_number);
    const nowIso = new Date().toISOString();

    // Append-only insert: historical draws are immutable once recorded
    const { error: insertErr } = await supabase.from("draws").insert({
      game: "wingo",
      interval: "30s",
      period_number: data.period_number,
      result_number: data.result_number,
      color,
      size,
      source: data.source,
      drawn_at: nowIso,
    });
    if (insertErr) {
      if (insertErr.code === "23505") {
        throw new Error(`Period ${data.period_number} is already recorded in the immutable draws ledger.`);
      }
      throw new Error(insertErr.message);
    }

    // Resolve pending predictions matching this period
    const { data: pending, error: pendErr } = await supabase
      .from("predictions")
      .select("id,model_id,period_number,predicted_size,abstained")
      .eq("period_number", data.period_number)
      .is("resolved_at_utc", null);
    if (pendErr) throw new Error(pendErr.message);

    let resolvedCount = 0;
    let hitCount = 0;
    const modelDeltas = new Map<string, { hits: number; bets: number; abstains: number }>();

    for (const p of pending ?? []) {
      const patch = computePendingResolution(
        p,
        { period_number: data.period_number, result_number: data.result_number, size },
        nowIso,
      );
      const { error: updErr } = await supabase
        .from("predictions")
        .update(patch)
        .eq("id", p.id)
        .is("resolved_at_utc", null);
      if (!updErr) {
        resolvedCount++;
        const delta = modelDeltas.get(p.model_id) ?? { hits: 0, bets: 0, abstains: 0 };
        if (patch.hit === null) {
          delta.abstains += 1;
        } else {
          delta.bets += 1;
          if (patch.hit) {
            delta.hits += 1;
            hitCount++;
          }
        }
        modelDeltas.set(p.model_id, delta);
      }
    }

    // Update online-learning model states using preceding draws
    const { data: recentDraws } = await supabase
      .from("draws")
      .select("period_number,result_number,color,size,drawn_at")
      .lt("period_number", data.period_number)
      .order("period_number", { ascending: false })
      .limit(20);

    const preceding = [...(recentDraws ?? [])].reverse().map(mapDrawRow);
    const precedingNums = preceding.map((d) => d.result_number);
    const prevPeriod = preceding[preceding.length - 1]?.period_number ?? null;
    const gapInfo = detectPeriodGap(prevPeriod, data.period_number);
    const resolvedDraw: DrawRow = {
      period_number: data.period_number,
      result_number: data.result_number,
      color,
      size,
      drawn_at: nowIso,
    };

    let modelsUpdated = 0;
    if (!gapInfo.hasGap) {
      const { data: onlineModels } = await supabase
        .from("model_configs")
        .select("*")
        .eq("online_update", true);

      // Model configs are read-only for clients; use service role only after operator check above
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      for (const m of onlineModels ?? []) {
        const delta = modelDeltas.get(m.model_id) ?? { hits: 0, bets: 0, abstains: 0 };
        let nextState = m.state_json;
        let nextWatermark = m.watermark_period;
        let nextUpdates = m.n_rolling_updates;

        if (m.family === "bayesian_mixture") {
          const valid = validateBayesianState(m.state_json, m.model_id);
          const updated = updateBayesianState(valid, precedingNums, resolvedDraw);
          nextState = updated as unknown as Json;
          nextWatermark = updated.last_period;
          nextUpdates = updated.n_rolling_updates;
        } else if (m.family === "accuracy_champion") {
          const valid = validateAccuracyChampionState(m.state_json, m.model_id);
          const updated = updateAccuracyChampionState(valid, precedingNums, resolvedDraw);
          nextState = updated as unknown as Json;
          nextWatermark = updated.last_period;
          nextUpdates = updated.n_rolling_updates;
        } else if (m.family === "lut_rolling") {
          const valid = validateLutPayload(m.state_json, m.model_id);
          const updated = updateLutState(valid, preceding, resolvedDraw);
          nextState = updated as unknown as Json;
          nextWatermark = updated.meta?.last_period ?? nextWatermark;
          nextUpdates = Number(updated.meta?.n_rolling_updates ?? nextUpdates);
        }

        const { error: updModelErr } = await supabaseAdmin
          .from("model_configs")
          .update({
            state_json: nextState,
            watermark_period: nextWatermark,
            n_rolling_updates: nextUpdates,
            cumulative_hits: m.cumulative_hits + delta.hits,
            cumulative_bets: m.cumulative_bets + delta.bets,
            cumulative_abstains: m.cumulative_abstains + delta.abstains,
            updated_at: nowIso,
          })
          .eq("model_id", m.model_id);
        if (updModelErr) throw new Error(updModelErr.message);
        modelsUpdated++;
      }
    }

    return {
      period_number: data.period_number,
      size,
      color,
      resolvedCount,
      hitCount,
      modelsUpdated,
      gapDetected: gapInfo.hasGap,
      missingPeriods: gapInfo.missingCount,
    };
  });

const issueSignalsSchema = z.object({
  model_ids: z.array(z.string()).min(1).optional(),
});

export const issuePredictionsForNextPeriod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => issueSignalsSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!(await hasOperatorAccess(supabase, userId))) {
      throw new Error("Operator or admin role is required to issue predictions.");
    }
    const [modelsRes, drawsRes] = await Promise.all([
      data.model_ids
        ? supabase.from("model_configs").select("*").in("model_id", data.model_ids)
        : supabase.from("model_configs").select("*"),
      supabase
        .from("draws")
        .select("period_number,result_number,color,size,drawn_at")
        .order("period_number", { ascending: false })
        .limit(1050),
    ]);
    if (modelsRes.error) throw new Error(modelsRes.error.message);
    if (drawsRes.error) throw new Error(drawsRes.error.message);

    const sortedDraws = [...(drawsRes.data ?? [])].reverse().map(mapDrawRow);
    if (sortedDraws.length < 14) {
      throw new Error("At least 14 historical draws are required to issue ensemble signals.");
    }

    const nowIso = new Date().toISOString();
    const rows = (modelsRes.data ?? []).map((m) => {
      const sig = predictWithModel(toModelRecord(m), sortedDraws);
      return {
        prediction_id: crypto.randomUUID(),
        model_id: sig.model_id,
        run_mode: "manual",
        period_number: sig.period_number,
        issued_at_utc: nowIso,
        predicted_size: sig.predicted_size,
        candidate_size: sig.candidate_size,
        abstained: sig.abstained,
        edge: sig.edge,
        confidence: sig.confidence,
        p_big: sig.p_big,
        p_small: sig.p_small,
        agreement: sig.agreement,
        votes: sig.votes,
        rule: sig.rule,
        details_json: sig.details as Json,
        data_through_period: sig.data_through_period,
        created_by: userId,
      };
    });

    const { error: insErr } = await supabase.from("predictions").insert(rows);
    if (insErr) throw new Error(insErr.message);

    return {
      period_number: rows[0]?.period_number ?? "",
      issued: rows.length,
      actionable: rows.filter((r) => !r.abstained).length,
    };
  });

const backtestSchema = z.object({
  model_id: z.enum(["wingo_30s_size_v1", "wingo_30s_size_v2"]),
  oos_steps: z.number().int().min(50).max(1500),
  min_edge: z.number().min(0).max(0.25).optional(),
});

export const runWalkForwardBacktest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => backtestSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!(await hasOperatorAccess(supabase, userId))) {
      throw new Error("Operator or admin role is required to run walk-forward evaluations.");
    }
    const [modelRes, drawsRes] = await Promise.all([
      supabase.from("model_configs").select("*").eq("model_id", data.model_id).single(),
      supabase
        .from("draws")
        .select("period_number,result_number")
        .order("period_number", { ascending: false })
        .limit(2000),
    ]);
    if (modelRes.error) throw new Error(modelRes.error.message);
    if (drawsRes.error) throw new Error(drawsRes.error.message);

    const sorted = [...(drawsRes.data ?? [])].reverse();
    const nums = sorted.map((d) => d.result_number);
    const cfg = validateMarkovConfig(structuredClone(modelRes.data.config_json), data.model_id);
    if (data.min_edge !== undefined && cfg.abstain) {
      cfg.abstain.min_edge = data.min_edge;
    }

    const summary = runMarkovWalkForward(nums, cfg, data.oos_steps);
    const evalKey = `wf_${data.model_id}_${Date.now()}`;
    const title = `Walk-Forward ${data.model_id} (${summary.n_oos} OOS)`;

    const { error: saveErr } = await supabase.from("eval_reports").insert({
      eval_key: evalKey,
      title,
      model_id: data.model_id,
      category: "walk_forward",
      n_eval: summary.n_oos,
      n_played: summary.n_played,
      accuracy: summary.accuracy,
      coverage: summary.coverage,
      p_value: summary.p_value_vs_coin,
      edge_claim: summary.edge_claim,
      summary_json: {
        ...summary,
        from_period: sorted[Math.max(0, sorted.length - summary.n_oos)]?.period_number,
        to_period: sorted[sorted.length - 1]?.period_number,
        min_edge: cfg.abstain?.min_edge ?? null,
      } as unknown as Json,
      created_by: userId,
    });
    if (saveErr) throw new Error(saveErr.message);

    return { evalKey, title, summary };
  });

const accountSchema = z.object({
  account_id: z
    .string()
    .trim()
    .min(3)
    .max(48)
    .regex(/^[a-zA-Z0-9_-]+$/, "Use letters, numbers, underscores, or hyphens"),
  label: z.string().trim().min(2).max(80),
  model_id: z.string().trim().min(1),
  stake_inr: z.number().positive().max(10000),
  dry_run: z.boolean(),
  live: z.boolean(),
  require_period_match: z.boolean(),
  max_basant_lottery_rpm: z.number().int().min(1).max(30),
  signal_fresh_seconds: z.number().int().min(5).max(120),
});

export const upsertBettingAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => accountSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    assertResearchOnlySettings(data);
    const { data: row, error } = await supabase
      .from("betting_accounts")
      .upsert(
        {
          account_id: data.account_id,
          label: data.label,
          model_id: data.model_id,
          game_code: "WinGo_30S",
          stake_inr: data.stake_inr,
          dry_run: data.dry_run,
          live: data.live,
          require_period_match: data.require_period_match,
          max_basant_lottery_rpm: data.max_basant_lottery_rpm,
          signal_fresh_seconds: data.signal_fresh_seconds,
          signal_mode: "db_stream",
          owner_user_id: userId,
          is_demo: false,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "account_id" },
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const deleteBettingAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ account_id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("betting_accounts")
      .delete()
      .eq("account_id", data.account_id)
      .eq("owner_user_id", context.userId);
    if (error) throw new Error(error.message);
    return { deleted: data.account_id };
  });

export const executeSignalForAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ account_id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: account, error: accErr } = await supabase
      .from("betting_accounts")
      .select("*")
      .eq("account_id", data.account_id)
      .single();
    if (accErr || !account) throw new Error("Account not found or access denied.");
    if (account.is_demo || account.owner_user_id !== userId) {
      throw new Error("Create your own betting account before running executions.");
    }

    const [modelRes, drawsRes] = await Promise.all([
      supabase.from("model_configs").select("*").eq("model_id", account.model_id).single(),
      supabase
        .from("draws")
        .select("period_number,result_number,color,size,drawn_at")
        .order("period_number", { ascending: false })
        .limit(1050),
    ]);
    if (modelRes.error) throw new Error(modelRes.error.message);

    const sortedDraws = [...(drawsRes.data ?? [])].reverse().map(mapDrawRow);
    const signal = predictWithModel(toModelRecord(modelRes.data), sortedDraws);

    if (signal.abstained || !signal.predicted_size) {
      return {
        executed: false,
        reason: `Model abstained for period ${signal.period_number} (${signal.rule})`,
        status: "abstained",
        betContent: null as string | null,
        period_number: signal.period_number,
        signaturePreview: null as string | null,
        responseSummary: null as string | null,
      };
    }

    const betContent = toBetContent(signal.predicted_size);
    const signedPayload = signLotteryPayload({
      gameCode: account.game_code,
      issueNumber: signal.period_number,
      amount: Number(account.stake_inr),
      betMultiple: 1,
      betContent,
    });

    let status = "dry_run_ok";
    let responseSummary = `Signed payload ready (sig=${String(signedPayload["signature"]).slice(0, 12)}…)`;

    assertResearchOnlySettings(account);

    const predictionId = crypto.randomUUID();
    const { error: logErr } = await supabase.from("bet_executions").insert({
      ts_utc: new Date().toISOString(),
      account_id: account.account_id,
      prediction_id: predictionId,
      model_id: account.model_id,
      period_number: signal.period_number,
      predicted_size: signal.predicted_size,
      bet_content: betContent,
      stake_inr: account.stake_inr,
      dry_run: account.dry_run,
      status,
      signal_age_sec: 0.4,
      response_summary: responseSummary,
      owner_user_id: userId,
      is_demo: false,
    });
    if (logErr) throw new Error(logErr.message);

    return {
      executed: true,
      reason: null as string | null,
      status,
      betContent: betContent as string | null,
      period_number: signal.period_number,
      signaturePreview: String(signedPayload["signature"]) as string | null,
      responseSummary: responseSummary as string | null,
    };
  });