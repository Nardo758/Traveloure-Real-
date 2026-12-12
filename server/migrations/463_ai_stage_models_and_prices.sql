-- 463 (Market Builder P2): per-stage model routing and owner-entered prices.
-- Seed the six stage defaults; NO price seed. Additive and re-runnable.

CREATE TABLE IF NOT EXISTS ai_stage_models (
  stage text PRIMARY KEY,
  provider text NOT NULL,
  model text NOT NULL,
  max_output_tokens integer NOT NULL DEFAULT 4096,
  temperature numeric(3,2) NOT NULL DEFAULT 0.20,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_stage_models_stage_check
    CHECK (stage IN ('research', 'extract', 'classify', 'photo_rank', 'hook_draft', 'review')),
  CONSTRAINT ai_stage_models_provider_check
    CHECK (provider IN ('anthropic', 'openai', 'deepseek', 'xai'))
);

INSERT INTO ai_stage_models (stage, provider, model, max_output_tokens, temperature)
VALUES
  ('research', 'xai', 'grok-4', 4096, 0.20),
  ('extract', 'deepseek', 'deepseek-chat', 4096, 0.20),
  ('classify', 'deepseek', 'deepseek-chat', 4096, 0.20),
  ('photo_rank', 'deepseek', 'deepseek-chat', 4096, 0.20),
  ('hook_draft', 'anthropic', 'claude-sonnet-4-5', 4096, 0.70),
  ('review', 'deepseek', 'deepseek-chat', 4096, 0.00)
ON CONFLICT (stage) DO NOTHING;

CREATE TABLE IF NOT EXISTS ai_model_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  model text NOT NULL,
  input_usd_per_mtok numeric(12,6) NOT NULL,
  output_usd_per_mtok numeric(12,6) NOT NULL,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  entered_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_model_prices_provider_check
    CHECK (provider IN ('anthropic', 'openai', 'deepseek', 'xai')),
  CONSTRAINT ai_model_prices_amounts_check
    CHECK (input_usd_per_mtok >= 0 AND output_usd_per_mtok >= 0),
  UNIQUE (provider, model, effective_from)
);

INSERT INTO platform_settings (setting_key, setting_value, description)
VALUES
  ('market_builder_default_budget_usd', '25', 'Market Builder default per-run budget cap in USD'),
  ('market_builder_monthly_budget_usd', '150', 'Market Builder monthly budget cap across all runs in USD')
ON CONFLICT (setting_key) DO NOTHING;
