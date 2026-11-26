CREATE TABLE public.model_runtime_states (
  model_id TEXT PRIMARY KEY REFERENCES public.model_configs(model_id) ON DELETE RESTRICT,
  family TEXT NOT NULL CHECK (family IN ('accuracy_champion', 'bayesian_mixture', 'lut_rolling')),
  state_mode TEXT NOT NULL DEFAULT 'rolling_experimental' CHECK (state_mode = 'rolling_experimental'),
  run_mode TEXT NOT NULL DEFAULT 'paper_rolling_exp' CHECK (run_mode = 'paper_rolling_exp'),
  schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  baseline_watermark_period TEXT,
  baseline_updates_count INTEGER NOT NULL DEFAULT 0 CHECK (baseline_updates_count >= 0),
  runtime_watermark_period TEXT,
  experimental_updates_count INTEGER NOT NULL DEFAULT 0 CHECK (experimental_updates_count >= 0),
  gap_halts_count INTEGER NOT NULL DEFAULT 0 CHECK (gap_halts_count >= 0),
  duplicate_skips_count INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_skips_count >= 0),
  last_gap_boundary JSONB,
  state_json JSONB NOT NULL,
  initialized_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT model_runtime_states_online_allowlist CHECK (
    model_id IN (
      'wingo_30s_size_accuracy_champion',
      'wingo_30s_size_bayesian_order_mixture_v0',
      'wingo_30s_size_lut_rolling_v0'
    )
  )
);

GRANT SELECT ON public.model_runtime_states TO authenticated;
GRANT ALL ON public.model_runtime_states TO service_role;

ALTER TABLE public.model_runtime_states ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Operators can view isolated rolling runtime states"
  ON public.model_runtime_states
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'operator')
    OR public.has_role(auth.uid(), 'admin')
  );

CREATE OR REPLACE FUNCTION public.enforce_runtime_state_monotonicity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.model_id IS DISTINCT FROM OLD.model_id
     OR NEW.family IS DISTINCT FROM OLD.family
     OR NEW.baseline_watermark_period IS DISTINCT FROM OLD.baseline_watermark_period
     OR NEW.baseline_updates_count IS DISTINCT FROM OLD.baseline_updates_count THEN
    RAISE EXCEPTION 'Baseline provenance fields on model_runtime_states are immutable (model_id=%)', OLD.model_id;
  END IF;

  IF NEW.experimental_updates_count < OLD.experimental_updates_count THEN
    RAISE EXCEPTION 'experimental_updates_count cannot decrease (model_id=%)', OLD.model_id;
  END IF;

  IF OLD.runtime_watermark_period IS NOT NULL
     AND NEW.runtime_watermark_period IS NOT NULL
     AND NEW.runtime_watermark_period::bigint < OLD.runtime_watermark_period::bigint THEN
    RAISE EXCEPTION 'runtime_watermark_period cannot regress (model_id=%)', OLD.model_id;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_runtime_state_monotonicity ON public.model_runtime_states;
CREATE TRIGGER trg_enforce_runtime_state_monotonicity
  BEFORE UPDATE ON public.model_runtime_states
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_runtime_state_monotonicity();

CREATE UNIQUE INDEX IF NOT EXISTS idx_predictions_unique_paper_rolling_exp
  ON public.predictions (model_id, period_number)
  WHERE run_mode = 'paper_rolling_exp';