import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { ModelRecord } from "@/lib/models/engine";
import type { DrawRow, SizeLabel } from "@/lib/models/types";
import {
  buildProspectivePaperPredictions,
  computePendingResolution,
} from "@/lib/research/paper-eval";
import {
  advanceRuntimeStateOverDraws,
  asExperimentalModelRecord,
  createIsolatedRuntimeState,
  hydrateRuntimeStateRow,
  isOnlineResearchModelId,
  ONLINE_RESEARCH_MODEL_IDS,
  PAPER_ROLLING_EXP_RUN_MODE,
  type ExperimentalRuntimeState,
} from "@/lib/research/runtime-state";

export interface RollingModelSyncSummary {
  modelId: string;
  initialized: boolean;
  updatesAdded: number;
  experimentalUpdatesTotal: number;
  runtimeWatermark: string | null;
  gapHaltsTotal: number;
}

export interface RollingResearchRunResult {
  ok: boolean;
  runMode: typeof PAPER_ROLLING_EXP_RUN_MODE;
  resolvedCount: number;
  issuedCount: number;
  targetPeriod: string | null;
  modelsSynced: RollingModelSyncSummary[];
  baselinesPreserved: true;
  realMoneyExecutionEnabled: false;
  error: string | null;
}

async function fetchPostWatermarkDraws(
  sb: SupabaseClient<Database>,
  afterPeriod: string | null,
): Promise<DrawRow[]> {
  const draws: DrawRow[] = [];
  let cursor = afterPeriod;
  for (;;) {
    let q = sb
      .from("draws")
      .select("period_number,result_number,color,size,drawn_at")
      .eq("game", "wingo")
      .eq("interval", "30s")
      .order("period_number", { ascending: true })
      .limit(1000);
    if (cursor) q = q.gt("period_number", cursor);
    const page = await q;
    if (page.error) throw new Error(page.error.message);
    const rows = page.data ?? [];
    for (const row of rows) {
      draws.push({
        period_number: row.period_number,
        result_number: row.result_number,
        color: row.color,
        size: row.size === "big" ? "big" : "small",
        drawn_at: row.drawn_at,
      });
    }
    if (rows.length < 1000) break;
    const tail = rows[rows.length - 1];
    if (!tail) break;
    cursor = tail.period_number;
  }
  return draws;
}

/**
 * Maintains persistent isolated rolling research states (`public.model_runtime_states`)
 * for the three online models, resolves pending `paper_rolling_exp` predictions, and
 * issues strictly pre-outcome `paper_rolling_exp` predictions without mutating `model_configs`.
 */
export async function runIsolatedRollingResearchEvaluation(
  sb: SupabaseClient<Database>,
  params: {
    models: ModelRecord[];
    sortedDraws: DrawRow[];
    nowMs: number;
  },
): Promise<RollingResearchRunResult> {
  const nowIso = new Date(params.nowMs).toISOString();

  // Step 1: Resolve pending experimental rolling predictions against recorded draws.
  const pendingRes = await sb
    .from("predictions")
    .select("id,period_number,predicted_size,abstained")
    .eq("run_mode", PAPER_ROLLING_EXP_RUN_MODE)
    .is("resolved_at_utc", null)
    .order("period_number", { ascending: true })
    .limit(500);
  if (pendingRes.error) throw new Error(pendingRes.error.message);

  let resolvedCount = 0;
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
      resolvedCount++;
    }
  }

  // Step 2: Load existing isolated runtime states for the 3 online models.
  const existingRes = await sb
    .from("model_runtime_states")
    .select("*")
    .in("model_id", [...ONLINE_RESEARCH_MODEL_IDS]);
  if (existingRes.error) throw new Error(existingRes.error.message);

  const existingById = new Map((existingRes.data ?? []).map((r) => [r.model_id, r]));
  const onlineBaselines = params.models.filter(
    (m) => isOnlineResearchModelId(m.model_id) && m.online_update,
  );

  // Fetch full post-watermark draw history only when bootstrapping a missing runtime state row.
  let bootstrapDraws: DrawRow[] | null = null;
  const needsBootstrap = onlineBaselines.some((m) => !existingById.has(m.model_id));
  if (needsBootstrap) {
    const earliestBaselineWatermark = onlineBaselines
      .map((m) => m.watermark_period)
      .filter((w): w is string => Boolean(w))
      .sort()[0] ?? null;
    bootstrapDraws = await fetchPostWatermarkDraws(sb, earliestBaselineWatermark);
  }

  const experimentalModels: ModelRecord[] = [];
  const modelsSynced: RollingModelSyncSummary[] = [];

  for (const baseline of onlineBaselines) {
    const existing = existingById.get(baseline.model_id);
    let runtime: ExperimentalRuntimeState;
    let initialized = false;

    if (!existing) {
      initialized = true;
      const fresh = createIsolatedRuntimeState(baseline);
      const sourceDraws = bootstrapDraws && bootstrapDraws.length > 0 ? bootstrapDraws : params.sortedDraws;
      const advanced = advanceRuntimeStateOverDraws(fresh, sourceDraws);
      runtime = advanced.runtime;

      const { error: insErr } = await sb.from("model_runtime_states").upsert(
        {
          model_id: runtime.model_id,
          family: runtime.family,
          state_mode: runtime.state_mode,
          run_mode: runtime.run_mode,
          schema_version: runtime.schema_version,
          baseline_watermark_period: runtime.baseline_watermark_period,
          baseline_updates_count: runtime.baseline_updates_count,
          runtime_watermark_period: runtime.runtime_watermark_period,
          experimental_updates_count: runtime.experimental_updates_count,
          gap_halts_count: runtime.gap_halts_count,
          duplicate_skips_count: runtime.duplicate_skips_count,
          last_gap_boundary: runtime.last_gap_boundary as unknown as Json,
          state_json: runtime.state_json as unknown as Json,
        },
        { onConflict: "model_id", ignoreDuplicates: true },
      );
      if (insErr) throw new Error(insErr.message);

      modelsSynced.push({
        modelId: runtime.model_id,
        initialized,
        updatesAdded: advanced.updatedCount,
        experimentalUpdatesTotal: runtime.experimental_updates_count,
        runtimeWatermark: runtime.runtime_watermark_period,
        gapHaltsTotal: runtime.gap_halts_count,
      });
    } else {
      const hydrated = hydrateRuntimeStateRow(existing);
      const advanced = advanceRuntimeStateOverDraws(hydrated, params.sortedDraws);
      runtime = advanced.runtime;

      if (advanced.changed) {
        const { error: updErr } = await sb
          .from("model_runtime_states")
          .update({
            runtime_watermark_period: runtime.runtime_watermark_period,
            experimental_updates_count: runtime.experimental_updates_count,
            gap_halts_count: runtime.gap_halts_count,
            duplicate_skips_count: runtime.duplicate_skips_count,
            last_gap_boundary: runtime.last_gap_boundary as unknown as Json,
            state_json: runtime.state_json as unknown as Json,
          })
          .eq("model_id", runtime.model_id);
        if (updErr) throw new Error(updErr.message);
      }

      modelsSynced.push({
        modelId: runtime.model_id,
        initialized: false,
        updatesAdded: advanced.updatedCount,
        experimentalUpdatesTotal: runtime.experimental_updates_count,
        runtimeWatermark: runtime.runtime_watermark_period,
        gapHaltsTotal: runtime.gap_halts_count,
      });
    }

    experimentalModels.push(asExperimentalModelRecord(baseline, runtime));
  }

  // Step 3: Issue strictly pre-outcome `paper_rolling_exp` predictions for the next period.
  const built = buildProspectivePaperPredictions({
    models: experimentalModels,
    sortedDraws: params.sortedDraws,
    nowMs: params.nowMs,
    runMode: PAPER_ROLLING_EXP_RUN_MODE,
  });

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

  return {
    ok: true,
    runMode: PAPER_ROLLING_EXP_RUN_MODE,
    resolvedCount,
    issuedCount,
    targetPeriod: built.targetPeriod,
    modelsSynced,
    baselinesPreserved: true,
    realMoneyExecutionEnabled: false,
    error: null,
  };
}