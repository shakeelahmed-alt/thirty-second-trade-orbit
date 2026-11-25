import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { predictWithModel, type ModelRecord } from "@/lib/models/engine";
import { colorOfDigit, sizeOf, type DrawRow, type ModelFamily } from "@/lib/models/types";
import type { Json } from "@/integrations/supabase/types";

/**
 * Managed scheduled tick replacing local macOS launchd hourly runners.
 * Authenticated exclusively via authenticateCronRequest (LOVABLE_CRON_SECRET).
 */
export const Route = createFileRoute("/api/public/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const drawBase = process.env["LOTTERY_DRAW_BASE"] ?? "https://draw.ar-lottery01.com";
        let syncedPeriod: string | null = null;

        try {
          const resp = await fetch(`${drawBase}/WinGo/WinGo_30S.json?ts=${Date.now()}`);
          if (resp.ok) {
            const clock = (await resp.json()) as {
              last?: { issueNumber?: string; number?: string | number };
            };
            const issue = clock.last?.issueNumber;
            const num = clock.last?.number !== undefined ? Number(clock.last.number) : NaN;
            if (issue && Number.isInteger(num) && num >= 0 && num <= 9) {
              await supabaseAdmin.from("draws").upsert(
                {
                  game: "wingo",
                  interval: "30s",
                  period_number: issue,
                  result_number: num,
                  color: colorOfDigit(num),
                  size: sizeOf(num),
                  source: "scheduled_clock",
                  drawn_at: new Date().toISOString(),
                },
                { onConflict: "game,interval,period_number" },
              );
              syncedPeriod = issue;
            }
          }
        } catch {
          // Upstream clock timeout is non-fatal; continue with stored draws
        }

        const [modelsRes, drawsRes] = await Promise.all([
          supabaseAdmin.from("model_configs").select("*"),
          supabaseAdmin
            .from("draws")
            .select("period_number,result_number,color,size,drawn_at")
            .order("period_number", { ascending: false })
            .limit(1050),
        ]);

        const sortedDraws: DrawRow[] = [...(drawsRes.data ?? [])].reverse().map((d) => ({
          period_number: d.period_number,
          result_number: d.result_number,
          color: d.color,
          size: d.size === "big" ? "big" : "small",
          drawn_at: d.drawn_at,
        }));

        let issued = 0;
        if (sortedDraws.length >= 14 && modelsRes.data) {
          const nowIso = new Date().toISOString();
          const rows = modelsRes.data.map((m) => {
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
            return {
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
            };
          });
          const { error } = await supabaseAdmin.from("predictions").insert(rows);
          if (!error) issued = rows.length;
        }

        return Response.json({ ok: true, syncedPeriod, issued });
      },
    },
  },
});