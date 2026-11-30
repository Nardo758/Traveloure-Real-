-- 453_reconciliation_exception_suppressions.sql — Stripe reconciliation drift-alert suppression.
--
-- WHY THIS EXISTS
-- ─────────────────
-- The daily reconciliation pass is append-only by design (migration 177): a drift fact stays on
-- reconciliation_exceptions forever, so a known test item (a Stripe test-mode PI, a QA booking)
-- re-alerts the admin digest every single pass even though an operator has already adjudicated it.
--
-- This table records THAT adjudication without touching the fact. It is the only new object; no
-- existing row is changed, and reconciliation_exceptions keeps its append-only posture (no UPDATE
-- and no DELETE anywhere against it — this table references it ON DELETE CASCADE only so a removed
-- fact cannot leave a dangling suppression).
--
-- REAL drift still alerts: the digest filters only exception ids listed here. Removing a row (Undo)
-- restores the alert on the next pass.
--
-- ADDITIVE DDL ONLY. One table, one unique index. Declared in shared/schema.ts in the same commit
-- (CLAUDE.md deploy-push rule).

CREATE TABLE IF NOT EXISTS reconciliation_exception_suppressions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::varchar,
  exception_id VARCHAR NOT NULL REFERENCES reconciliation_exceptions(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'known_test',
  note TEXT,
  actor_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);

-- ONE adjudication per DRIFT FACT: the digest matches suppressions by the exception's dedupe_key,
-- which is itself unique on reconciliation_exceptions.
CREATE UNIQUE INDEX IF NOT EXISTS recon_exc_supp_dedupe_idx
  ON reconciliation_exception_suppressions (dedupe_key);

-- One row per exception as well, so a second press answers the existing adjudication.
CREATE UNIQUE INDEX IF NOT EXISTS recon_exc_supp_exception_idx
  ON reconciliation_exception_suppressions (exception_id);
