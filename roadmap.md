# ALL MODELS — AUTO

- [x] Stop all historical gap recovery attempts and establish fresh prospective paper evaluation boundary (`fresh-prospective-v1`, period `20261126100052215`, `2026-11-26T18:27:00.000Z`); separate fresh vs. previous performance statistics while keeping frozen (`paper_auto`) and rolling (`paper_rolling_exp`) tracks independent and preserving all six models, historical records, prior losses, and lifecycle semantics.
- [x] Restore Python OBSERVED/ABSTAIN lifecycle semantics (`classifyPredictionStatus`, `paperStatusData`, `ModelSummaries`, `SystemStatusStrip`) so resolved abstentions with authoritative draws classify as `OBSERVED`, open abstentions awaiting draws classify as `ABSTAIN`, and unresolved directional picks with draws remain `PENDING`; harden exact period-number, digit-to-size, and post-close matching in `computePendingResolution`, batch draw resolution across `paper_auto`, `manual`, and `paper_rolling_exp`, and expand authoritative `matchedDraws` coverage in `getResearchEvidence`.
- [x] Fix OBSERVED counter conflation (`observed: resolved.length` → true `OBSERVED` status separated from `processed` count across dashboard, model cards, live table, and prediction history) and map all 5 stored model configuration statuses (`baseline`, `hourly_live_baseline`, `research_only`, `research_shadow_candidate`, `research_champion`) separately from paper runtime health; update provenance cutover constant to confirmed `2026-11-26T15:43:00.930Z`.
- [x] Persist isolated rolling research states (`public.model_runtime_states` with monotonic trigger, operator read-only RLS, `src/functions/runtime-state.helpers.ts`, fault-isolated tick integration emitting `paper_rolling_exp` predictions) for the three online models (`accuracy_champion`, `bayesian_mixture`, `lut_rolling`) without mutating immutable `model_configs` baselines.
- [x] Correct misleading confidence reporting and invalid probability calibration metrics (`src/lib/research/calibration.ts`, `src/lib/models/engine.ts`, `src/lib/research/runtime-state.ts`, Analytics & Prediction History views): Bayesian stores predicted-side posterior probability instead of `|edge|`; Accuracy Champion reports vote agreement (`agreement/votes`) with `confidence=null`; LUT reports non-probabilistic min-table frequency with `p_big=null`; Brier/LogLoss/ECE run strictly on validated `p_big` for probabilistic models only.
- [x] Publish Python-to-TypeScript LUT parity corrections (`lut-parity-v1.1`, base fix commit `233c82d`, deployed timestamp `2026-11-26T15:40:00Z`): LUT 3-color violet normalization (`normalizeLutColor`) and Rolling LUT `meta.n_updates` counter sync; stamp post-fix `paper_auto` LUT/Markov predictions and `/api/public/tick` responses with `correction_version` and `correction_deployed_at_utc` while preserving all 6 original models, historical predictions (5,712 pre-fix `paper_auto` rows through period `20261126100051879`), isolated experimental rolling states, browser extension, scheduler, and real-money safeguards.

- [x] Reuse isolated execution sessions for independent six-model admission, settlement, deduplication and gap-aware per-model statistics; default to ALL MODELS — AUTO.
- [x] Extend the existing read-only Chrome bridge/overlay to six independent signals and refresh its downloadable ZIP (v1.1.0).
- [x] Run 43 focused execution/bridge tests and signed-in START/STOP verification; two genuine executions settled after STOP with no new admissions, five other models abstained; desktop/mobile checked without overflow or runtime errors. Models, database and scheduler unchanged. Publication is not requested for this change; actual-site extension connectivity still requires platform authorization.

# Read-only Chrome Manifest V3 browser monitor

- [x] Build Manifest V3 extension under `extension/` with explicit platform authorization gate, read-only WinGo 30s period and BIG/SMALL control detection, strict period/staleness rejection, and immediate STOP teardown.
- [x] Wire Execution Desk START/STOP controls and Browser CONNECTED/DISCONNECTED status indicator to the same-origin bridge, and expose `wingo-monitor-extension.zip` download with installation instructions.

# Targeted Execution Desk cleanup and publication

- [x] Remove virtual withdrawal interface, demo account display and Basant onboarding guide; preserve existing START/STOP, required execution settings, history and emergency safeguards.
- [x] Request publication of current Execution Desk using existing verification evidence; automatic build passed, no repeated tests or backend changes. Deployment completion is not yet confirmed.

# Execution Desk simplification

- [x] Simplify to model/amount, prominent START/STOP, live counters, and pending-settlement withdrawal gate; preserve user-configured account assumptions without invented provider rates.
- [x] Keep browser simulation running across app pages with existing components; active/pending sessions refresh evidence every 10 seconds, idle views every 30 seconds; cloud scheduler unchanged.
- [x] Verify changed execution behavior: 26 focused tests passed, signed-in desktop/550px checks without overflow/errors, genuine selected-model admission stayed pending after STOP, settled HIT automatically, then virtual withdrawal read back balance 76 VU and trading profit 1 VU.
- Closed-browser simulation is outside the approved cleanup scope; existing cloud paper_auto evaluation remains operational.

# Simulation-only execution completion

- [x] Extend the existing desk with one-model selection, profit/loss/duration stops, Resume/Disconnect, read-only synchronization monitoring, and stopped-only virtual withdrawals. 21 focused tests passed; signed-in controls, one genuine selected-model admission, virtual withdrawal readback, responsive layouts and isolated mock Big/Small clicks passed. Latest admission remained pending during observation; period mismatch was visibly reported.

- [x] Reuse paper_auto evidence in an isolated browser virtual account and filterable execution ledger.
- [x] Add explicit financial assumptions, simulation controls, deduplication and pre-outcome admission safeguards; user values remain configurable, without assumed provider rates.
- [x] Run focused simulation tests (13 passed), existing paper evaluation tests (4 passed), and signed-in desktop/mobile checks: 5 fresh virtual entries, 2 real-outcome settlements, all controls worked, zero overflow/runtime errors/external wagers.
- Continuous cloud virtual-account execution is outside the approved cleanup scope; existing paper_auto scheduler remains unchanged.
- Publication is covered by the current targeted cleanup task above.

# Production finalization

- [x] Add truthful database, freshness, scheduler heartbeat, and failure indicators.
- [x] Verify administrator access and desktop/mobile dashboard pages in preview and production.
- [x] Run model parity and final automated tests; verify preserved record/state hashes.
- [x] Publish and observe five consecutive successful production scheduled ingestions (22:30–22:34 UTC; five HTTP 200 deliveries).
- [x] Report resource usage, costs, backups and remaining limitations in final production report.
- [x] Record user-confirmed newest backup: 2026-11-25 19:07:00 UTC (inventory not independently accessible).

# Research dashboard upgrade

- [x] Refresh frontend model cards and system status using existing cached evidence; signed-in dashboard/models checked at 1280px, 550px and 375px with no overflow or page errors; 11 focused evidence tests passed. Backend unchanged; this visual update is not published.

- [x] Add dark research shell, collapsible navigation, and PKT presentation (source-local hourly stamps remain explicitly unconverted).
- [x] Replace command screen with observed-data statistics and six historical model summaries.
- [x] Add filtered accuracy reports and gap-aware historical streak analysis; reuse paper/backtest tools.
- [x] Verify all eight archive dataset hashes/counts and display inventory; all six model configuration/state snapshots unchanged. Claimed 697,898-record staging dataset is not present and remains unverified.
- [x] Test signed-in report filters, desktop views and nine mobile pages; no overflow or page errors. 22 focused integration/parity tests passed; build OK.
- [x] Add retained error logs, backup evidence, scheduler counts and clearly dated usage/cost evidence. Live billing/backup inventory monitoring requires a separate approved integration.
- [x] Historical gap recovery permanently stopped by operator decision; live billing integration remains on hold.
- [x] Add CSV/JSONL source-gated recovery facility with strict validation, conflict rejection and runtime gap manifests; 0 recovered, exact boundary gap 22,999 (prior 23,025 report corrected).
- [x] Missing historical outcome import permanently stopped; fresh prospective evaluation starts at period `20261126100052215` (`2026-11-26T18:27:00.000Z`).
- [x] Verify 697,898-record staging dataset (`incremental_20261113T060230Z.jsonl`) and update manifest & Datasets view.
- [x] Implement automated prospective `paper_auto` evaluation in `/api/public/tick` (read-only models, gap-bounded, pre-outcome), verify live resolution & deduplication, and publish to production.
- [x] Match reference header, active navigation, safety panel and colored statistics using the existing dark theme and genuine statistics only; no invented backup inventory or controls.
- [x] Verify all nine signed-in pages at 1280px, 550px and 375px; paper simulation (589 sessions), six model views and mobile navigation accessible; zero overflow/runtime errors. Focused routing test and build passed.
- [x] Requested publication to https://thirty-second-trade-orbit.lovable.app after essential frontend checks and a clear basic security scan; deployment completion not yet verified. Production collection code and configuration unchanged.
- [x] Redesign Command Center to match `WinGo_Dashboard.jpg` dark-navy layout (6 top status cards, Live Game 30s + Next Prediction consensus + Recent 10 results, 6-Model Live Status table, Basant Club locked status panel, Overall Paper Performance gauge, Prediction History recent & full filterable `/predictions` ledger with period-number draw matching, and System Activity).
