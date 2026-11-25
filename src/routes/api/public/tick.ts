import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { runPublicOutcomeIngestion } from "@/functions/live-ingestion.helpers";

/**
 * Managed scheduled public outcome ingestion endpoint (research-only mode).
 * Authenticated exclusively via authenticateCronRequest (LOVABLE_CRON_SECRET).
 *
 * Safety & Research Invariants:
 *  1) Fetches completed WinGo 30s outcomes from AR-Lottery's public GetHistoryIssuePage.json
 *     (primary ar-lottery01 with ar-lottery06 fallback) — no Basant credentials required.
 *  2) Validates each draw's individual UTC completion timestamp from its period index rather
 *     than copying response serviceTime across all draws.
 *  3) Append-only inserts with duplicate skipping and conflict rejection (never overwrites).
 *  4) Preserves all 2,000 historical archive rows and all 6 original trained model snapshots.
 *  5) Keeps live prediction scheduling and real-money execution permanently disabled.
 */
export const Route = createFileRoute("/api/public/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const drawBase = process.env["LOTTERY_DRAW_BASE"] ?? "https://draw.ar-lottery01.com";

        try {
          const result = await runPublicOutcomeIngestion(supabaseAdmin, {
            triggerSource: "scheduled_tick",
            drawBase,
          });

          const statusCode = result.ok
            ? 200
            : result.connectionStatus === "offline"
              ? 502
              : 409;
          return Response.json(result, { status: statusCode });
        } catch (err) {
          return Response.json(
            {
              ok: false,
              step: "public_outcome_ingestion",
              error: err instanceof Error ? err.message : "Unexpected ingestion error",
              livePredictionSchedulingEnabled: false,
              realMoneyExecutionEnabled: false,
            },
            { status: 500 },
          );
        }
      },
    },
  },
});