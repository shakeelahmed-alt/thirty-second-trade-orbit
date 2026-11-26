import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { ModelRecord } from "@/lib/models/engine";
import type { DrawRow, ModelFamily, SizeLabel } from "@/lib/models/types";
import {
  buildProspectivePaperPredictions,
  computePendingResolution,
  FRESH_EVALUATION_BOUNDARY,
  PAPER_AUTO_RUN_MODE,
  RESEARCH_CORRECTION_DEPLOYED_AT_UTC,
  RESEARCH_CORRECTION_VERSION,
  type EvaluationBoundary,
} from "@/lib/research/paper-eval";
import {
  runIsolatedRollingResearchEvaluation,
  type RollingResearchRunResult,
} from "@/functions/runtime-state.helpers";

export interface PaperEvaluationRunResult {
  ok: boolean;
  resolvedCount: number;
  resolvedHits: number;
  resolvedMisses: number;
  resolvedAbstains: number;
  resolvedManualCount: number;
  issuedCount: number;
  targetPeriod: string | null;
  dataThroughPeriod: string | null;
  contiguousLength: number;
  skippedReason: string | null;
  modelsPreserved: true;
  realMoneyExecutionEnabled: false;
  correctionVersion: typeof RESEARCH_CORRECTION_VERSION;
  correctionDeployedAtUtc: typeof RESEARCH_CORRECTION_DEPLOYED_AT_UTC;
  freshEvaluationBoundary: EvaluationBoundary;
  rollingEvaluation: RollingResearchRunResult | null;
  error: string | null;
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

/**
 * Runs automated research-only prospective paper evaluation:
 *  1) Resolves pending `paper_auto` predictions whose true draw outcomes are now in `draws`.
 *  2) Issues strictly pre-outcome prospective `paper_auto` predictions for the next period
 *     using only the unbroken contiguous draw tail and read-only `model_configs`.
 *  3) Never mutates `model_configs`, `betting_accounts`, or `bet_executions`.
 */
export async function runAutomatedPaperEvaluation(
  sb: SupabaseClient<Database>,
  opts?: { nowMs?: number },
): Promise<PaperEvaluationRunResult> {
  const nowMs = opts?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Step 1: Resolve pending prospective paper predictions against recorded outcomes.
  // Also resolves pending operator-issued `manual` predictions against authoritative draws
  // while leaving preserved historical imported tracks untouched.
  const pendingRes = await sb
    .from("predictions")
    .select("id,run_mode,period_number,predicted_size,abstained")
    .in("run_mode", [PAPER_AUTO_RUN_MODE, "manual"])
    .is("resolved_at_utc", null)
    .order("period_number", { ascending: true })
    .limit(500);
  if (pendingRes.error) throw new Error(pendingRes.error.message);

  let resolvedCount = 0;
  let resolvedHits = 0;
  let resolvedMisses = 0;
  let resolvedAbstains = 0;
  let resolvedManualCount = 0;

  const pendingRows = pendingRes.data ?? [];
  if (pendingRows.length > 0) {
    const periods = [...new Set(pendingRows.map((p) => p.period_number))];
    const drawMap = new Map<
      string,
      { period_number: string; result_number: number; size: SizeLabel }
    >();
    for (let i = 0; i < periods.length; i += 200) {
      const batch = periods.slice(i, i + 200);
      const drawsMatchRes = await sb
        .from("draws")
        .select("period_number,result_number,size")
        .eq("game", "wingo")
        .eq("interval", "30s")
        .in("period_number", batch);
      if (drawsMatchRes.error) throw new Error(drawsMatchRes.error.message);
      for (const d of drawsMatchRes.data ?? []) {
        drawMap.set(d.period_number, {
          period_number: d.period_number,
          result_number: d.result_number,
          size: (d.size === "big" ? "big" : "small") as SizeLabel,
        });
      }
    }

    for (const p of pendingRows) {
      const matched = drawMap.get(p.period_number);
      if (!matched) continue;
      const patch = computePendingResolution(p, matched, nowIso);
      const { error: updErr } = await sb
        .from("predictions")
        .update(patch)
        .eq("id", p.id)
        .is("resolved_at_utc", null);
      if (updErr) throw new Error(updErr.message);
      if (p.run_mode === PAPER_AUTO_RUN_MODE) {
        resolvedCount++;
        if (patch.hit === true) resolvedHits++;
        else if (patch.hit === false) resolvedMisses++;
        else resolvedAbstains++;
      } else {
        resolvedManualCount++;
      }
    }
  }

  // Step 2: Read all six preserved model_configs (read-only) and recent draws.
  const [modelsRes, recentDrawsRes] = await Promise.all([
    sb.from("model_configs").select("*").order("model_id", { ascending: true }),
    sb
      .from("draws")
      .select("period_number,result_number,color,size,drawn_at")
      .eq("game", "wingo")
      .eq("interval", "30s")
      .order("period_number", { ascending: false })
      .limit(1050),
  ]);
  if (modelsRes.error) throw new Error(modelsRes.error.message);
  if (recentDrawsRes.error) throw new Error(recentDrawsRes.error.message);

  const sortedDraws: DrawRow[] = [...(recentDrawsRes.data ?? [])].reverse().map((row) => ({
    period_number: row.period_number,
    result_number: row.result_number,
    color: row.color,
    size: row.size === "big" ? "big" : "small",
    drawn_at: row.drawn_at,
  }));
  const models = (modelsRes.data ?? []).map(toModelRecord);

  const built = buildProspectivePaperPredictions({ models, sortedDraws, nowMs });

  // Step 3: Idempotently insert prospective paper predictions (never overwrite earliest issuance).
  let issuedCount = 0;
  if (built.rows.length > 0) {
    const payload = built.rows.map((r) => ({
      ...r,
      details_json: r.details_json as Json,
    }));
    const { data: inserted, error: insErr } = await sb
      .from("predictions")
      .upsert(payload, { onConflict: "prediction_id", ignoreDuplicates: true })
      .select("id");
    if (insErr) throw new Error(insErr.message);
    issuedCount = inserted?.length ?? 0;
  }

  // Step 4: Advance isolated persistent rolling states & emit separate `paper_rolling_exp` predictions.
  // Fault-isolated so experimental rolling evaluation can never impact `paper_auto` or `model_configs`.
  let rollingEvaluation: RollingResearchRunResult | null = null;
  try {
    rollingEvaluation = await runIsolatedRollingResearchEvaluation(sb, {
      models,
      sortedDraws,
      nowMs,
    });
  } catch (rollErr) {
    rollingEvaluation = {
      ok: false,
      runMode: "paper_rolling_exp",
      resolvedCount: 0,
      issuedCount: 0,
      targetPeriod: null,
      modelsSynced: [],
      baselinesPreserved: true,
      realMoneyExecutionEnabled: false,
      error: rollErr instanceof Error ? rollErr.message : "Rolling state evaluation error",
    };
  }

  return {
    ok: true,
    resolvedCount,
    resolvedHits,
    resolvedMisses,
    resolvedAbstains,
    resolvedManualCount,
    issuedCount,
    targetPeriod: built.targetPeriod,
    dataThroughPeriod: built.dataThroughPeriod,
    contiguousLength: built.contiguousLength,
    skippedReason: built.skippedReason,
    modelsPreserved: true,
    realMoneyExecutionEnabled: false,
    correctionVersion: RESEARCH_CORRECTION_VERSION,
    correctionDeployedAtUtc: RESEARCH_CORRECTION_DEPLOYED_AT_UTC,
    freshEvaluationBoundary: FRESH_EVALUATION_BOUNDARY,
    rollingEvaluation,
    error: null,
  };
}