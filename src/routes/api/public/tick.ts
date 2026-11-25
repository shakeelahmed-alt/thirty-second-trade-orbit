import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { updateAccuracyChampionState } from "@/lib/models/accuracy-champion";
import { updateBayesianState } from "@/lib/models/bayesian";
import {
  detectPeriodGap,
  predictWithModel,
  validateAccuracyChampionState,
  validateBayesianState,
  validateLutPayload,
  type ModelRecord,
} from "@/lib/models/engine";
import { updateLutState } from "@/lib/models/lut";
import { evaluateStopGate } from "@/lib/models/markov";
import {
  colorOfDigit,
  sizeOf,
  type DrawRow,
  type ModelFamily,
} from "@/lib/models/types";
import type { Json } from "@/integrations/supabase/types";

function currentHourBucket(iso: string): string {
  return `${iso.slice(0, 13)}:00Z`;
}

/**
 * Managed scheduled tick replacing local macOS launchd hourly runners.
 * Authenticated exclusively via authenticateCronRequest (LOVABLE_CRON_SECRET).
 * Performs:
 *  1) Upstream draw clock sync + period gap detection
 *  2) Automatic resolution of pending predictions against actual outcomes
 *  3) Watermark-guarded rolling updates for online models (skipped if sequence gap detected)
 *  4) Hourly run tracking & supervisor stop-gate evaluation
 *  5) Next-period signal issuance for non-stopped models (strict error propagation, zero silent ok:true)
 */
export const Route = createFileRoute("/api/public/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const drawBase = process.env["LOTTERY_DRAW_BASE"] ?? "https://draw.ar-lottery01.com";
        const nowIso = new Date().toISOString();
        const hourBucket = currentHourBucket(nowIso);

        let syncedPeriod: string | null = null;
        let upstreamOk = false;
        let upstreamError: string | null = null;
        let resolvedCount = 0;
        let modelsUpdated = 0;
        let rollingSkippedDueToGap = false;
        let gapInfo = { hasGap: false, missingCount: 0, isDailyRollover: false };

        // Read latest stored period before sync for gap detection
        const latestBeforeRes = await supabaseAdmin
          .from("draws")
          .select("period_number")
          .order("period_number", { ascending: false })
          .limit(1);
        if (latestBeforeRes.error) {
          return Response.json(
            { ok: false, step: "read_latest_draw", error: latestBeforeRes.error.message },
            { status: 500 },
          );
        }
        const prevLatestPeriod = latestBeforeRes.data?.[0]?.period_number ?? null;

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const resp = await fetch(`${drawBase}/WinGo/WinGo_30S.json?ts=${Date.now()}`, {
            signal: controller.signal,
          });
          clearTimeout(timer);

          if (!resp.ok) {
            upstreamError = `Upstream draw clock returned HTTP ${resp.status}`;
          } else {
            upstreamOk = true;
            const clock = (await resp.json()) as {
              last?: { issueNumber?: string; number?: string | number };
            };
            const issue = clock.last?.issueNumber;
            const num = clock.last?.number !== undefined ? Number(clock.last.number) : NaN;
            if (!issue || !/^\d+$/.test(issue) || !Number.isInteger(num) || num < 0 || num > 9) {
              upstreamOk = false;
              upstreamError = "Malformed upstream clock payload (invalid issueNumber or result digit).";
            } else {
              gapInfo = detectPeriodGap(prevLatestPeriod, issue);
              const size = sizeOf(num);
              const color = colorOfDigit(num);

              const { error: upsertErr } = await supabaseAdmin.from("draws").upsert(
                {
                  game: "wingo",
                  interval: "30s",
                  period_number: issue,
                  result_number: num,
                  color,
                  size,
                  source: "scheduled_clock",
                  drawn_at: nowIso,
                },
                { onConflict: "game,interval,period_number" },
              );
              if (upsertErr) {
                return Response.json(
                  { ok: false, step: "upsert_draw", error: upsertErr.message },
                  { status: 500 },
                );
              }
              syncedPeriod = issue;

              // 2) Automatically resolve all pending predictions for this period
              const { data: pending, error: pendErr } = await supabaseAdmin
                .from("predictions")
                .select("id,model_id,predicted_size,abstained")
                .eq("period_number", issue)
                .is("resolved_at_utc", null);
              if (pendErr) {
                return Response.json(
                  { ok: false, step: "load_pending_predictions", error: pendErr.message },
                  { status: 500 },
                );
              }

              const modelDeltas = new Map<string, { hits: number; bets: number; abstains: number }>();
              for (const p of pending ?? []) {
                const isAbstain = p.abstained || !p.predicted_size;
                const hit = isAbstain ? null : p.predicted_size === size;
                const { error: resErr } = await supabaseAdmin
                  .from("predictions")
                  .update({
                    actual_number: num,
                    actual_size: size,
                    hit,
                    resolved_at_utc: nowIso,
                  })
                  .eq("id", p.id);
                if (resErr) {
                  return Response.json(
                    { ok: false, step: "resolve_prediction", error: resErr.message },
                    { status: 500 },
                  );
                }
                resolvedCount++;
                const delta = modelDeltas.get(p.model_id) ?? { hits: 0, bets: 0, abstains: 0 };
                if (isAbstain) {
                  delta.abstains += 1;
                } else {
                  delta.bets += 1;
                  if (hit) delta.hits += 1;
                }
                modelDeltas.set(p.model_id, delta);
              }

              // 3) Advance rolling states for online models (guarded against non-contiguous gaps)
              const { data: onlineModels, error: onlineErr } = await supabaseAdmin
                .from("model_configs")
                .select("*")
                .eq("online_update", true);
              if (onlineErr) {
                return Response.json(
                  { ok: false, step: "load_online_models", error: onlineErr.message },
                  { status: 500 },
                );
              }

              if (gapInfo.hasGap) {
                rollingSkippedDueToGap = true;
              } else {
                const { data: precData, error: precErr } = await supabaseAdmin
                  .from("draws")
                  .select("period_number,result_number,color,size,drawn_at")
                  .lt("period_number", issue)
                  .order("period_number", { ascending: false })
                  .limit(20);
                if (precErr) {
                  return Response.json(
                    { ok: false, step: "load_preceding_draws", error: precErr.message },
                    { status: 500 },
                  );
                }
                const preceding: DrawRow[] = [...(precData ?? [])].reverse().map((d) => ({
                  period_number: d.period_number,
                  result_number: d.result_number,
                  color: d.color,
                  size: d.size === "big" ? "big" : "small",
                  drawn_at: d.drawn_at,
                }));
                const precedingNums = preceding.map((d) => d.result_number);
                const resolvedDraw: DrawRow = {
                  period_number: issue,
                  result_number: num,
                  color,
                  size,
                  drawn_at: nowIso,
                };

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

                  const { error: modUpdErr } = await supabaseAdmin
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
                  if (modUpdErr) {
                    return Response.json(
                      { ok: false, step: "update_model_state", model_id: m.model_id, error: modUpdErr.message },
                      { status: 500 },
                    );
                  }
                  modelsUpdated++;
                }
              }

              // 4) Update hourly_runs & evaluate supervisor stop-gates
              for (const [modelId, delta] of modelDeltas.entries()) {
                const track = `scheduled_${modelId}`;
                const { data: existingRun } = await supabaseAdmin
                  .from("hourly_runs")
                  .select("id,hits,bets,abstains,stopped_early")
                  .eq("track", track)
                  .eq("hour_local", hourBucket)
                  .maybeSingle();

                const nextHits = (existingRun?.hits ?? 0) + delta.hits;
                const nextBets = (existingRun?.bets ?? 0) + delta.bets;
                const nextAbstains = (existingRun?.abstains ?? 0) + delta.abstains;
                const gate = evaluateStopGate(nextBets, nextHits);
                const accuracy = nextBets > 0 ? nextHits / nextBets : null;
                const totalSteps = nextBets + nextAbstains;
                const coverage = totalSteps > 0 ? nextBets / totalSteps : null;

                const { error: runErr } = await supabaseAdmin.from("hourly_runs").upsert(
                  {
                    track,
                    model_id: modelId,
                    hour_local: hourBucket,
                    steps_requested: 120,
                    hits: nextHits,
                    bets: nextBets,
                    abstains: nextAbstains,
                    accuracy,
                    coverage,
                    stopped_early: Boolean(existingRun?.stopped_early || gate.stop),
                    stop_kind: gate.kind,
                    stop_reason: gate.reason,
                    exit_code: 0,
                  },
                  { onConflict: "track,hour_local" },
                );
                if (runErr) {
                  return Response.json(
                    { ok: false, step: "upsert_hourly_run", error: runErr.message },
                    { status: 500 },
                  );
                }
              }
            }
          }
        } catch (err) {
          upstreamOk = false;
          upstreamError = err instanceof Error ? err.message : "Upstream clock fetch failed";
        }

        const [modelsRes, drawsRes, stoppedRunsRes] = await Promise.all([
          supabaseAdmin.from("model_configs").select("*"),
          supabaseAdmin
            .from("draws")
            .select("period_number,result_number,color,size,drawn_at")
            .order("period_number", { ascending: false })
            .limit(1050),
          supabaseAdmin
            .from("hourly_runs")
            .select("model_id")
            .eq("hour_local", hourBucket)
            .eq("stopped_early", true),
        ]);

        if (modelsRes.error) {
          return Response.json(
            { ok: false, step: "load_models", error: modelsRes.error.message },
            { status: 500 },
          );
        }
        if (drawsRes.error) {
          return Response.json(
            { ok: false, step: "load_draws", error: drawsRes.error.message },
            { status: 500 },
          );
        }

        const stoppedModelIds = new Set((stoppedRunsRes.data ?? []).map((r) => r.model_id));

        const sortedDraws: DrawRow[] = [...(drawsRes.data ?? [])].reverse().map((d) => ({
          period_number: d.period_number,
          result_number: d.result_number,
          color: d.color,
          size: d.size === "big" ? "big" : "small",
          drawn_at: d.drawn_at,
        }));

        let issued = 0;
        const skippedStopped: string[] = [];
        const modelErrors: Array<{ model_id: string; error: string }> = [];

        if (sortedDraws.length >= 14 && modelsRes.data) {
          const rows = [];
          for (const m of modelsRes.data) {
            if (stoppedModelIds.has(m.model_id)) {
              skippedStopped.push(m.model_id);
              continue;
            }
            try {
              const rec: ModelRecord = {
                model_id: m.model_id,
                display_name: m.display_name,
                family: m.family as ModelFamily,
                status: m.status,
                online_update: m.online_update,
                config_json: (m.config_json ?? {}) as Record<string, unknown>,
                state_json: m.state_json,
                watermark_period: m.watermark_period,
                n_rolling_updates: m.n_rolling_updates,
                cumulative_hits: m.cumulative_hits,
                cumulative_bets: m.cumulative_bets,
                cumulative_abstains: m.cumulative_abstains,
              };
              const sig = predictWithModel(rec, sortedDraws);
              rows.push({
                prediction_id: crypto.randomUUID(),
                model_id: sig.model_id,
                run_mode: "scheduled",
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
              });
            } catch (err) {
              modelErrors.push({
                model_id: m.model_id,
                error: err instanceof Error ? err.message : "Model prediction failed",
              });
            }
          }

          if (rows.length > 0) {
            const targetPeriod = rows[0]!.period_number;
            const { data: existingPreds } = await supabaseAdmin
              .from("predictions")
              .select("model_id")
              .eq("period_number", targetPeriod)
              .eq("run_mode", "scheduled");
            const alreadyIssued = new Set((existingPreds ?? []).map((p) => p.model_id));
            const newRows = rows.filter((r) => !alreadyIssued.has(r.model_id));

            if (newRows.length > 0) {
              const { error: insErr } = await supabaseAdmin.from("predictions").insert(newRows);
              if (insErr) {
                return Response.json(
                  { ok: false, step: "insert_predictions", error: insErr.message, upstreamOk, syncedPeriod },
                  { status: 500 },
                );
              }
              issued = newRows.length;
            }
          }
        }

        const ok = upstreamOk && modelErrors.length === 0;
        return Response.json(
          {
            ok,
            upstreamOk,
            upstreamError,
            syncedPeriod,
            gapInfo,
            rollingSkippedDueToGap,
            resolvedCount,
            modelsUpdated,
            issued,
            skippedStopped,
            modelErrors,
          },
          { status: ok ? 200 : upstreamOk ? 500 : 502 },
        );
      },
    },
  },
});