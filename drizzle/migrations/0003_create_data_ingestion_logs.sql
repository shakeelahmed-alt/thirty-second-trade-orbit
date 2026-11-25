CREATE TABLE public.data_ingestion_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  trigger_source TEXT NOT NULL DEFAULT 'operator_sync',
  connection_status TEXT NOT NULL CHECK (connection_status IN ('connected', 'degraded', 'offline')),
  endpoint_used TEXT NOT NULL,
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  latest_period TEXT,
  latest_number INTEGER CHECK (latest_number IS NULL OR (latest_number >= 0 AND latest_number <= 9)),
  latest_size TEXT CHECK (latest_size IS NULL OR latest_size IN ('big', 'small')),
  latest_color TEXT,
  latest_drawn_at TIMESTAMPTZ,
  inserted_count INTEGER NOT NULL DEFAULT 0 CHECK (inserted_count >= 0),
  duplicate_count INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  conflict_count INTEGER NOT NULL DEFAULT 0 CHECK (conflict_count >= 0),
  rejected_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
  missing_periods_total INTEGER NOT NULL DEFAULT 0 CHECK (missing_periods_total >= 0),
  historical_gap_count INTEGER NOT NULL DEFAULT 22937 CHECK (historical_gap_count >= 0),
  live_gap_count INTEGER NOT NULL DEFAULT 0 CHECK (live_gap_count >= 0),
  total_stored_records INTEGER NOT NULL DEFAULT 0 CHECK (total_stored_records >= 0),
  conflicts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_data_ingestion_logs_synced_at ON public.data_ingestion_logs (synced_at DESC);

GRANT SELECT, INSERT ON public.data_ingestion_logs TO authenticated;
GRANT ALL ON public.data_ingestion_logs TO service_role;

ALTER TABLE public.data_ingestion_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Operators can view ingestion logs"
  ON public.data_ingestion_logs
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'operator')
    OR public.has_role(auth.uid(), 'admin')
  );

CREATE POLICY "Operators can insert ingestion logs"
  ON public.data_ingestion_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'operator')
    OR public.has_role(auth.uid(), 'admin')
  );