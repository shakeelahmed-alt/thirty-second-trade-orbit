REVOKE SELECT ON public.draws FROM anon;
DROP POLICY IF EXISTS "Anyone can view draws" ON public.draws;
DROP POLICY IF EXISTS "Authenticated operators can insert draws" ON public.draws;
DROP POLICY IF EXISTS "Authenticated operators can update draws" ON public.draws;

CREATE POLICY "Operators can view draws"
  ON public.draws
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Operators can insert draws"
  ON public.draws
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Operators can update draws"
  ON public.draws
  FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

REVOKE SELECT ON public.model_configs FROM anon;
DROP POLICY IF EXISTS "Anyone can view model configs" ON public.model_configs;
DROP POLICY IF EXISTS "Authenticated operators can update model configs" ON public.model_configs;

CREATE POLICY "Operators can view model configs"
  ON public.model_configs
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Operators can update model configs"
  ON public.model_configs
  FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

REVOKE SELECT ON public.predictions FROM anon;
DROP POLICY IF EXISTS "Anyone can view predictions" ON public.predictions;
DROP POLICY IF EXISTS "Authenticated operators can update own or unresolved prediction" ON public.predictions;

CREATE POLICY "Operators or owners can view predictions"
  ON public.predictions
  FOR SELECT
  TO authenticated
  USING (
    created_by = auth.uid()
    OR public.has_role(auth.uid(), 'operator')
    OR public.has_role(auth.uid(), 'admin')
  );

CREATE POLICY "Operators or owners can update predictions"
  ON public.predictions
  FOR UPDATE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR (
      created_by IS NULL
      AND hit IS NULL
      AND (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'))
    )
  )
  WITH CHECK (
    created_by = auth.uid()
    OR (
      created_by IS NULL
      AND (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'))
    )
  );

REVOKE SELECT ON public.hourly_runs FROM anon;
DROP POLICY IF EXISTS "Anyone can view hourly runs" ON public.hourly_runs;
DROP POLICY IF EXISTS "Authenticated operators can log hourly runs" ON public.hourly_runs;

CREATE POLICY "Operators can view hourly runs"
  ON public.hourly_runs
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Operators can log hourly runs"
  ON public.hourly_runs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'operator') OR public.has_role(auth.uid(), 'admin'));

REVOKE SELECT ON public.eval_reports FROM anon;
DROP POLICY IF EXISTS "Anyone can view eval reports" ON public.eval_reports;

CREATE POLICY "Operators or owners can view eval reports"
  ON public.eval_reports
  FOR SELECT
  TO authenticated
  USING (
    created_by = auth.uid()
    OR public.has_role(auth.uid(), 'operator')
    OR public.has_role(auth.uid(), 'admin')
  );