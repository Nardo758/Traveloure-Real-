-- 464 (Market Builder P2): one row per AI call. NO prompt, response, key or headers.
-- Additive and re-runnable.

CREATE TABLE IF NOT EXISTS ai_call_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  build_id text,
  stage text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(12,6) NOT NULL DEFAULT 0,
  usage_missing boolean NOT NULL DEFAULT false,
  ok boolean NOT NULL,
  error_class text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_call_log_build_created_idx
  ON ai_call_log (build_id, created_at);

CREATE INDEX IF NOT EXISTS ai_call_log_created_idx
  ON ai_call_log (created_at);
