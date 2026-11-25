-- 1. Make historical draws strictly append-only for authenticated operators (no direct UPDATE)
DROP POLICY IF EXISTS "Operators can update draws" ON public.draws;
REVOKE UPDATE ON public.draws FROM authenticated;

ALTER TABLE public.draws
  ADD CONSTRAINT draws_digit_size_consistency
  CHECK ((result_number >= 5 AND size = 'big') OR (result_number <= 4 AND size = 'small'));

-- 2. Protect model_configs from direct client-side UPDATE (online rolling updates run via role-verified server handler)
DROP POLICY IF EXISTS "Operators can update model configs" ON public.model_configs;
REVOKE UPDATE ON public.model_configs FROM authenticated;

ALTER TABLE public.model_configs
  ADD CONSTRAINT model_configs_counters_valid
  CHECK (
    n_rolling_updates >= 0
    AND cumulative_hits >= 0
    AND cumulative_bets >= 0
    AND cumulative_abstains >= 0
    AND cumulative_hits <= cumulative_bets
  );

-- 3. Validate predictions bounds, digit-size consistency, prevent duplicate scheduled signals, and lock resolved predictions
ALTER TABLE public.predictions
  ADD CONSTRAINT predictions_prob_bounds_valid
  CHECK (
    (p_big IS NULL OR (p_big >= 0 AND p_big <= 1))
    AND (p_small IS NULL OR (p_small >= 0 AND p_small <= 1))
    AND (confidence IS NULL OR (confidence >= 0 AND confidence <= 1))
    AND (edge IS NULL OR (edge >= -1 AND edge <= 1))
  );

ALTER TABLE public.predictions
  ADD CONSTRAINT predictions_actual_size_consistency
  CHECK (
    (actual_number IS NULL AND actual_size IS NULL)
    OR (actual_number >= 5 AND actual_size = 'big')
    OR (actual_number <= 4 AND actual_size = 'small')
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_predictions_unique_scheduled
  ON public.predictions (model_id, period_number)
  WHERE run_mode = 'scheduled';

CREATE OR REPLACE FUNCTION public.prevent_resolved_prediction_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.resolved_at_utc IS NOT NULL THEN
    RAISE EXCEPTION 'Resolved predictions are immutable and cannot be modified (prediction_id=%)', OLD.prediction_id;
  END IF;
  IF NEW.model_id IS DISTINCT FROM OLD.model_id
     OR NEW.period_number IS DISTINCT FROM OLD.period_number
     OR NEW.predicted_size IS DISTINCT FROM OLD.predicted_size
     OR NEW.candidate_size IS DISTINCT FROM OLD.candidate_size
     OR NEW.abstained IS DISTINCT FROM OLD.abstained THEN
    RAISE EXCEPTION 'Issued prediction fields cannot be altered after issuance (prediction_id=%)', OLD.prediction_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_resolved_prediction_tampering ON public.predictions;
CREATE TRIGGER trg_prevent_resolved_prediction_tampering
  BEFORE UPDATE ON public.predictions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_resolved_prediction_tampering();

-- 4. Validate hourly_runs counters and bounds
ALTER TABLE public.hourly_runs
  ADD CONSTRAINT hourly_runs_stats_valid
  CHECK (
    steps_requested > 0
    AND hits >= 0
    AND bets >= 0
    AND abstains >= 0
    AND hits <= bets
    AND (accuracy IS NULL OR (accuracy >= 0 AND accuracy <= 1))
    AND (coverage IS NULL OR (coverage >= 0 AND coverage <= 1))
  );

-- 5. Validate eval_reports bounds and protect against invalid statistical counters
ALTER TABLE public.eval_reports
  ADD CONSTRAINT eval_reports_stats_valid
  CHECK (
    (n_eval IS NULL OR n_eval >= 0)
    AND (n_played IS NULL OR n_played >= 0)
    AND (accuracy IS NULL OR (accuracy >= 0 AND accuracy <= 1))
    AND (coverage IS NULL OR (coverage >= 0 AND coverage <= 1))
    AND (p_value IS NULL OR (p_value >= 0 AND p_value <= 1))
  );

-- 6. Validate bet_executions positive stake
ALTER TABLE public.bet_executions
  ADD CONSTRAINT bet_executions_stake_positive
  CHECK (stake_inr > 0);