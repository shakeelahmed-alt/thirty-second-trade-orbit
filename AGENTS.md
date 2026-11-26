<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project architecture

- Keep virtual execution sessions isolated in user-keyed browser storage under Web Locks; admit only fresh pre-outcome paper_auto records, pause on page reopen, and never write simulation actions to preserved research or wagering tables.
- Mount the isolated virtual session provider in the shared app shell so navigation does not halt processing; require all pending entries to settle before withdrawal, and retain each entry's execution stake for settlement.
- Keep virtual risk stops, model selection and stopped-only withdrawals in the existing simulation state; derive countdown from a labeled local UTC clock and collection health from recorded outcomes, not a betting-page connection.

- Keep `createServerFn` modules under `src/functions/` (never `src/server/`) because TanStack Start's import-protection plugin blocks `**/server/**` in client RPC bundles.
- Keep WinGo 30s prediction engines, walk-forward math, stop-gates, and AR-Lottery MD5 signing pure and Worker-compatible under `src/lib/models/`, with trained model lookup states persisted in Lovable Cloud `model_configs.state_json`.
- Protect `/api/public/tick` exclusively with `authenticateCronRequest` so scheduled ticks replace local macOS `launchd` agents without exposing privileged writes.
- Keep `draws` append-only, restrict `model_configs` rolling-state updates to operator-verified server handlers, and reject missing or malformed trained states with `ModelValidationError` rather than falling back across model families.
- Keep public AR-Lottery outcome parsing, per-period UTC timestamp derivation, and conflict checks pure under `src/lib/live-ingestion.ts`, and keep `/api/public/tick` in research-only outcome-collection mode with live prediction scheduling and real-money execution disabled.
- Keep pure prospective paper evaluation helpers under `src/lib/research/paper-eval.ts` and server orchestration under `src/functions/paper-eval.helpers.ts`; `/api/public/tick` runs read-only `paper_auto` resolution and strictly pre-outcome issuance without mutating `model_configs` or enabling real-money execution.
- Derive dashboard health from database reads and persisted scheduled ingestion heartbeats, never from assumed scheduler configuration, so missing deliveries remain visible.

- Keep dashboard research aggregation pure under `src/lib/research/` and use authenticated read-only evidence functions under `src/functions/`; never mutate original model states to produce dashboard metrics.
- Exclude unverifiable, late, future-data and repeated prediction evidence from research aggregates; bound streaks by model, track, missing periods and abstentions so displayed statistics cannot imply continuous coverage.
- Label Cloud usage snapshots with their measurement window and keep runtime credits separate from estimates and cash billing; do not expose privileged metering access to browser users.
- Keep the shared brand header above the sidebar/content row and offset the desktop sidebar below it so navigation remains available without overlapping the header.
- Keep historical gap recovery imports permanently stopped (`historicalDatasetImport` rejects execution and `/datasets` displays stopped status) and partition fresh vs. pre-boundary prospective paper statistics via `FRESH_EVALUATION_BOUNDARY` / `isInFreshEvaluationWindow` in `src/lib/research/paper-eval.ts` without deleting historical records or combining frozen (`paper_auto`) and rolling (`paper_rolling_exp`) tracks.
- Derive live model card metrics from cached validated paper_auto evidence in frontend presentation helpers; keep configuration status distinct from execution health and show N/A when evidence is unavailable.
- Keep Chrome Manifest V3 browser connectivity strictly read-only under `extension/` with same-origin `window.postMessage` bridging in `src/lib/research/browser-bridge.ts`; require explicit platform authorization, reject mismatched or stale periods, terminate monitoring immediately on STOP, and never access credentials or trigger clicks.
- Represent all-model execution with an explicit mode in the existing isolated session; admit only the original model allowlist, keep model-period keys and per-model gap-bounded statistics, and transmit independent overlay signals rather than consensus to avoid changing research algorithms.
- Persist isolated online rolling research states in `public.model_runtime_states` (operator read-only RLS, monotonic server-only updates under `src/functions/runtime-state.helpers.ts`) with separate `paper_rolling_exp` predictions and gap-halted transitions so immutable `model_configs` baselines and `paper_auto` stay untouched.
- Gate probability calibration metrics (Brier, log loss, 10-bin ECE) in `src/lib/research/calibration.ts` strictly on validated `p_big` outputs for probabilistic models (`markov_v1`, `markov_v2`, `bayesian_mixture`) and label non-probabilistic vote/LUT outputs separately so raw agreement ratios or edge magnitudes are never scored as probabilities.
- Normalize dual-color violet draw tokens to `"violet"` inside `src/lib/models/lut.ts` (`normalizeLutColor`) and keep `meta.n_updates` synced with `meta.n_rolling_updates` so LUT lookups and rolling updates match the original Python 3-color tables without mutating raw stored draws.
