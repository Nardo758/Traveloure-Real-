-- 489: weekend digest send ledger (board-weekend-digest, approved Dec 11 2026).
--
-- One new table, born empty: one row per account per week, so the weekend digest is sent at most once a week.
-- No existing table is changed. No CHECK, no DEFAULT on status, no backfill, no data. Declared in shared/schema.ts.
-- The unique index is on a table this same migration creates, so it is born empty and cannot be violated.
-- The subscription itself lives in users.preferences.weekendDigest (the one preferences writer), not here.
-- 488 is the Planning lane's number.

CREATE TABLE IF NOT EXISTS weekend_digest_sends (
  id            varchar PRIMARY KEY,
  -- The account the digest is for. A deleted account takes its ledger rows with it.
  user_id       varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The city the digest was about (market key, for example 'kyoto').
  market_key    varchar(64) NOT NULL,
  -- The Friday of the weekend, in the city's own calendar, 'YYYY-MM-DD'.
  week_key      varchar(10) NOT NULL,
  -- Which digest this account was sent that week: 'free' or 'plus'. App-enforced, no CHECK.
  -- #7 ships writing only 'free'. The Plus build starts writing 'plus' with no migration.
  -- One row per account per week either way, so a member never gets both.
  variant       varchar(16) NOT NULL,
  -- Plus only: the ready-made day trip featured on top. NULL for 'free', and NULL for a
  -- 'plus' week with no day trip ready. No FK, so #7 does not depend on any Plus table.
  featured_ref  varchar(64),
  -- claimed | queued | skipped. App-enforced, no CHECK.
  status        varchar(16) NOT NULL,
  -- Why a claimed row sent nothing: no_events, footer_missing, suppressed, unverified_email.
  -- (A 'plus' row with a day trip ready is not skipped for no_events.)
  skip_reason   varchar(64),
  -- How many events the email carried. NULL when nothing was sent.
  event_count   integer,
  -- The email_outbox row, once queued. No FK: outbox rows can be pruned.
  outbox_id     bigint,
  claimed_at    timestamptz NOT NULL DEFAULT now(),
  queued_at     timestamptz
);

-- The guard: one row per account per week, whatever the city.
CREATE UNIQUE INDEX IF NOT EXISTS weekend_digest_sends_user_week_uniq
  ON weekend_digest_sends (user_id, week_key);

-- For the job health read: what happened in a city in a given week.
CREATE INDEX IF NOT EXISTS weekend_digest_sends_market_week_idx
  ON weekend_digest_sends (market_key, week_key);
