import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { runPublicOutcomeIngestion } from "@/functions/live-ingestion.helpers";
import {
  runAutomatedPaperEvaluation,
  type PaperEvaluationRunResult,
} from "@/functions/paper-eval.helpers";
import {
  FRESH_EVALUATION_BOUNDARY,
  RESEARCH_CORRECTION_DEPLOYED_AT_UTC,
  RESEARCH_CORRECTION_VERSION,
} from "@/lib/research/paper-eval";

/**
 * Managed scheduled public outcome ingestion + prospective paper evaluation endpoint (research-only).
 * Authenticated exclusively via authenticateCronRequest (LOVABLE_CRON_SECRET).
 *
 * Safety & Research Invariants:
 *  1) Fetches completed WinGo 30s outcomes from AR-Lottery's public GetHistoryIssuePage.json
 *     (primary ar-lottery01 with ar-lottery06 fallback) — no Basant credentials required.
 *  2) Validates each draw's individual UTC completion timestamp from its period index rather
 *     than copying response serviceTime across all draws.
 *  3) Append-only inserts with duplicate skipping and conflict rejection (never overwrites).
 *  4) Preserves all historical archive rows and all 6 original trained model snapshots read-only.
 *  5) Resolves pending `paper_auto` predictions and issues strictly pre-outcome prospective
 *     paper predictions without crossing gaps; real-money execution stays permanently disabled.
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

          let paperEvaluation: PaperEvaluationRunResult | null = null;
          if (result.connectionStatus !== "offline") {
            try {
              paperEvaluation = await runAutomatedPaperEvaluation(supabaseAdmin);
            } catch (evalErr) {
              paperEvaluation = {
                ok: false,
                resolvedCount: 0,
                resolvedHits: 0,
                resolvedMisses: 0,
                resolvedAbstains: 0,
                resolvedManualCount: 0,
                issuedCount: 0,
                targetPeriod: null,
                dataThroughPeriod: null,
                contiguousLength: 0,
                skippedReason: null,
                modelsPreserved: true,
                realMoneyExecutionEnabled: false,
                correctionVersion: RESEARCH_CORRECTION_VERSION,
                correctionDeployedAtUtc: RESEARCH_CORRECTION_DEPLOYED_AT_UTC,
                freshEvaluationBoundary: FRESH_EVALUATION_BOUNDARY,
                rollingEvaluation: null,
                error: evalErr instanceof Error ? evalErr.message : "Paper evaluation error",
              };
            }
          }

          const statusCode = result.ok
            ? 200
            : result.connectionStatus === "offline"
              ? 502
              : 409;
          return Response.json(
            {
              ...result,
              paperEvaluationEnabled: true,
              paperEvaluation,
            },
            { status: statusCode },
          );
        } catch (err) {
          return Response.json(
            {
              ok: false,
              step: "public_outcome_ingestion",
              error: err instanceof Error ? err.message : "Unexpected ingestion error",
              paperEvaluationEnabled: true,
              realMoneyExecutionEnabled: false,
            },
            { status: 500 },
          );
        }
      },
    },
  },
});