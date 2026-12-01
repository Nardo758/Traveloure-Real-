-- 454_qa_checklist_progress.sql — the QA checklist saved on the SERVER (not in a browser).
--
-- WHY THIS EXISTS
-- ─────────────────
-- /admin/qa-checklist kept its ticks, notes, tester and start time in localStorage under
-- `traveloure_qa_checklist_v2`, so the checklist was per-browser: a different machine, a cleared
-- profile or an incognito window lost the run, and two admins could not see the same progress.
--
-- ADDITIVE DDL ONLY. One table, keyed by the admin who owns the checklist row. No existing row is
-- touched. Declared in shared/schema.ts in the same commit (CLAUDE.md deploy-push rule).
--
-- `statuses` and `notes` are JSONB maps (check id -> state) so the checklist's own shape can evolve
-- without a migration per field, exactly as the browser copy did.

CREATE TABLE IF NOT EXISTS qa_checklist_progress (
  admin_user_id VARCHAR PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  statuses JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  tester TEXT,
  started_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
