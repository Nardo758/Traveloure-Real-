-- 462 (Market Builder P1): encrypted per-provider AI credentials.
-- One active row per provider via a partial unique index. Superseded/revoked rows keep only
-- last4 for the audit trail: ciphertext, IV and tag are wiped. Additive; safe to re-run.

CREATE TABLE IF NOT EXISTS ai_provider_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  ciphertext text,
  iv text,
  tag text,
  last4 varchar(4) NOT NULL,
  master_key_version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz,
  revoked_at timestamptz,
  last_tested_at timestamptz,
  last_test_ok boolean,
  last_test_error text,
  CONSTRAINT ai_provider_credentials_provider_check
    CHECK (provider IN ('anthropic', 'openai', 'deepseek', 'xai')),
  CONSTRAINT ai_provider_credentials_status_check
    CHECK (status IN ('active', 'superseded', 'revoked')),
  CONSTRAINT ai_provider_credentials_active_material_check
    CHECK (status <> 'active' OR (ciphertext IS NOT NULL AND iv IS NOT NULL AND tag IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_provider_credentials_one_active
  ON ai_provider_credentials (provider)
  WHERE status = 'active';
