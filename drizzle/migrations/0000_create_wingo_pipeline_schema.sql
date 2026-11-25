CREATE TYPE public.app_role AS ENUM ('admin', 'operator', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own roles"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
$$;

CREATE TABLE public.draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game text NOT NULL DEFAULT 'wingo',
  interval text NOT NULL DEFAULT '30s',
  period_number text NOT NULL,
  result_number integer NOT NULL CHECK (result_number BETWEEN 0 AND 9),
  color text NOT NULL,
  size text NOT NULL CHECK (size IN ('big', 'small')),
  source text NOT NULL DEFAULT 'archive',
  drawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (game, interval, period_number)
);

GRANT SELECT ON public.draws TO anon, authenticated;
GRANT INSERT, UPDATE ON public.draws TO authenticated;
GRANT ALL ON public.draws TO service_role;

ALTER TABLE public.draws ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view draws"
  ON public.draws
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated operators can insert draws"
  ON public.draws
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY "Authenticated operators can update draws"
  ON public.draws
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE INDEX idx_draws_period_desc ON public.draws (game, interval, period_number DESC);

CREATE TABLE public.model_configs (
  model_id text PRIMARY KEY,
  display_name text NOT NULL,
  family text NOT NULL,
  status text NOT NULL DEFAULT 'research_only',
  game text NOT NULL DEFAULT 'wingo',
  interval text NOT NULL DEFAULT '30s',
  target text NOT NULL DEFAULT 'size',
  online_update boolean NOT NULL DEFAULT false,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  state_json jsonb,
  watermark_period text,
  n_rolling_updates integer NOT NULL DEFAULT 0,
  cumulative_hits integer NOT NULL DEFAULT 0,
  cumulative_bets integer NOT NULL DEFAULT 0,
  cumulative_abstains integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.model_configs TO anon, authenticated;
GRANT UPDATE ON public.model_configs TO authenticated;
GRANT ALL ON public.model_configs TO service_role;

ALTER TABLE public.model_configs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view model configs"
  ON public.model_configs
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated operators can update model configs"
  ON public.model_configs
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE TABLE public.predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prediction_id text UNIQUE NOT NULL,
  model_id text NOT NULL REFERENCES public.model_configs(model_id) ON DELETE CASCADE,
  run_mode text NOT NULL DEFAULT 'manual',
  period_number text NOT NULL,
  issued_at_utc timestamptz NOT NULL DEFAULT now(),
  predicted_size text CHECK (predicted_size IS NULL OR predicted_size IN ('big', 'small')),
  candidate_size text CHECK (candidate_size IS NULL OR candidate_size IN ('big', 'small')),
  abstained boolean NOT NULL DEFAULT false,
  edge double precision,
  confidence double precision,
  p_big double precision,
  p_small double precision,
  agreement integer,
  votes integer,
  rule text,
  details_json jsonb,
  data_through_period text,
  actual_number integer CHECK (actual_number IS NULL OR actual_number BETWEEN 0 AND 9),
  actual_size text CHECK (actual_size IS NULL OR actual_size IN ('big', 'small')),
  hit boolean,
  resolved_at_utc timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.predictions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.predictions TO authenticated;
GRANT ALL ON public.predictions TO service_role;

ALTER TABLE public.predictions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view predictions"
  ON public.predictions
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated operators can insert own predictions"
  ON public.predictions
  FOR INSERT
  TO authenticated
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "Authenticated operators can update own or unresolved predictions"
  ON public.predictions
  FOR UPDATE
  TO authenticated
  USING (created_by = auth.uid() OR (created_by IS NULL AND hit IS NULL))
  WITH CHECK (created_by = auth.uid() OR created_by IS NULL);

CREATE POLICY "Authenticated operators can delete own predictions"
  ON public.predictions
  FOR DELETE
  TO authenticated
  USING (created_by = auth.uid());

CREATE INDEX idx_predictions_model_period ON public.predictions (model_id, period_number DESC);
CREATE INDEX idx_predictions_issued_desc ON public.predictions (issued_at_utc DESC);

CREATE TABLE public.hourly_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track text NOT NULL,
  model_id text NOT NULL,
  hour_local text NOT NULL,
  steps_requested integer NOT NULL DEFAULT 100,
  hits integer NOT NULL DEFAULT 0,
  bets integer NOT NULL DEFAULT 0,
  abstains integer NOT NULL DEFAULT 0,
  accuracy double precision,
  coverage double precision,
  stopped_early boolean NOT NULL DEFAULT false,
  stop_kind text,
  stop_reason text,
  exit_code integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (track, hour_local)
);

GRANT SELECT ON public.hourly_runs TO anon, authenticated;
GRANT INSERT ON public.hourly_runs TO authenticated;
GRANT ALL ON public.hourly_runs TO service_role;

ALTER TABLE public.hourly_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view hourly runs"
  ON public.hourly_runs
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated operators can log hourly runs"
  ON public.hourly_runs
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE INDEX idx_hourly_runs_track_hour ON public.hourly_runs (track, hour_local DESC);

CREATE TABLE public.eval_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eval_key text UNIQUE NOT NULL,
  title text NOT NULL,
  model_id text,
  category text NOT NULL DEFAULT 'research',
  n_eval integer,
  n_played integer,
  accuracy double precision,
  coverage double precision,
  p_value double precision,
  edge_claim boolean,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.eval_reports TO anon, authenticated;
GRANT INSERT, DELETE ON public.eval_reports TO authenticated;
GRANT ALL ON public.eval_reports TO service_role;

ALTER TABLE public.eval_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view eval reports"
  ON public.eval_reports
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated operators can create eval reports"
  ON public.eval_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "Authenticated operators can delete own eval reports"
  ON public.eval_reports
  FOR DELETE
  TO authenticated
  USING (created_by = auth.uid());

CREATE TABLE public.betting_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text UNIQUE NOT NULL,
  label text NOT NULL,
  model_id text NOT NULL REFERENCES public.model_configs(model_id),
  game_code text NOT NULL DEFAULT 'WinGo_30S',
  stake_inr numeric(10,2) NOT NULL DEFAULT 1 CHECK (stake_inr > 0),
  dry_run boolean NOT NULL DEFAULT true,
  live boolean NOT NULL DEFAULT false,
  require_period_match boolean NOT NULL DEFAULT true,
  max_basant_lottery_rpm integer NOT NULL DEFAULT 6 CHECK (max_basant_lottery_rpm >= 1 AND max_basant_lottery_rpm <= 30),
  signal_fresh_seconds integer NOT NULL DEFAULT 25 CHECK (signal_fresh_seconds >= 5 AND signal_fresh_seconds <= 120),
  signal_mode text NOT NULL DEFAULT 'db_stream',
  watermark_period text,
  owner_user_id uuid,
  is_demo boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.betting_accounts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.betting_accounts TO authenticated;
GRANT ALL ON public.betting_accounts TO service_role;

ALTER TABLE public.betting_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "View demo or own betting accounts"
  ON public.betting_accounts
  FOR SELECT
  TO anon, authenticated
  USING (is_demo = true OR owner_user_id = auth.uid());

CREATE POLICY "Authenticated users create own betting accounts"
  ON public.betting_accounts
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_user_id = auth.uid() AND is_demo = false);

CREATE POLICY "Authenticated users update own betting accounts"
  ON public.betting_accounts
  FOR UPDATE
  TO authenticated
  USING (owner_user_id = auth.uid() AND is_demo = false)
  WITH CHECK (owner_user_id = auth.uid() AND is_demo = false);

CREATE POLICY "Authenticated users delete own betting accounts"
  ON public.betting_accounts
  FOR DELETE
  TO authenticated
  USING (owner_user_id = auth.uid() AND is_demo = false);

CREATE TABLE public.bet_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ts_utc timestamptz NOT NULL DEFAULT now(),
  account_id text NOT NULL REFERENCES public.betting_accounts(account_id) ON DELETE CASCADE,
  prediction_id text,
  model_id text NOT NULL,
  period_number text NOT NULL,
  predicted_size text NOT NULL CHECK (predicted_size IN ('big', 'small')),
  bet_content text NOT NULL,
  stake_inr numeric(10,2) NOT NULL DEFAULT 1,
  dry_run boolean NOT NULL DEFAULT true,
  status text NOT NULL,
  signal_age_sec double precision,
  response_summary text,
  owner_user_id uuid,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.bet_executions TO anon, authenticated;
GRANT INSERT, DELETE ON public.bet_executions TO authenticated;
GRANT ALL ON public.bet_executions TO service_role;

ALTER TABLE public.bet_executions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "View demo or own bet executions"
  ON public.bet_executions
  FOR SELECT
  TO anon, authenticated
  USING (is_demo = true OR owner_user_id = auth.uid());

CREATE POLICY "Authenticated users create own bet executions"
  ON public.bet_executions
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_user_id = auth.uid() AND is_demo = false);

CREATE POLICY "Authenticated users delete own bet executions"
  ON public.bet_executions
  FOR DELETE
  TO authenticated
  USING (owner_user_id = auth.uid() AND is_demo = false);

CREATE INDEX idx_bet_executions_account_ts ON public.bet_executions (account_id, ts_utc DESC);
