-- 486 - Group date polls on a shared plan (board-group-date-polls; behavior, strings P1 to P59 and this SQL
-- approved by Leon, Dec 11 2026).
-- 484 is on feat/planning-board and 485 is reserved on the details branch, so this is 486.
-- FOUR new tables, born empty. Additive only: no ALTER on any existing table, no backfill, no default rows.
-- Idempotent per AUTHORING.md (IF NOT EXISTS everywhere). No CHECK and no status column: value sets are
-- app-enforced in shared/date-poll.ts. All four tables and every index below are declared in shared/schema.ts
-- in the same commit (deploy-push durability rule). Each unique index sits on a table this file creates, so
-- no existing row can violate it.

-- One poll on one plan. It belongs to the plan, not the share link, so a link reset keeps it.
CREATE TABLE IF NOT EXISTS plan_date_polls (
  id varchar PRIMARY KEY,
  trip_id varchar NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  created_by varchar REFERENCES users(id) ON DELETE SET NULL,
  closes_at timestamp,            -- optional deadline; NULL = none. "Voting closed" is computed on read.
  closed_at timestamp,            -- NULL = open
  picked_option_id varchar,       -- NULL = none picked (open, or closed without a pick). App-enforced link.
  created_at timestamp NOT NULL DEFAULT now()
);
-- One OPEN poll per plan.
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_date_polls_open_trip ON plan_date_polls (trip_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_plan_date_polls_trip ON plan_date_polls (trip_id, created_at);

-- 2 to 6 options, in the owner's order. A one-day occasion has start_date = end_date.
CREATE TABLE IF NOT EXISTS plan_date_poll_options (
  id varchar PRIMARY KEY,
  poll_id varchar NOT NULL REFERENCES plan_date_polls(id) ON DELETE CASCADE,
  "position" integer NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_time varchar(5),          -- "HH:MM" wall clock, as typed; NULL = no time
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_date_poll_options_position ON plan_date_poll_options (poll_id, "position");

-- One guest on one poll. Same privacy shape as plan_share_rsvps: no IP, user agent or session id;
-- the guest's edit key is stored only as its hash.
CREATE TABLE IF NOT EXISTS plan_date_poll_voters (
  id varchar PRIMARY KEY,
  poll_id varchar NOT NULL REFERENCES plan_date_polls(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  email varchar(255),
  marketing_opt_in boolean NOT NULL DEFAULT false,
  marketing_opt_in_at timestamp,
  consent_copy_version varchar(16),
  manage_token_sha256 varchar(64) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_date_poll_voters_manage ON plan_date_poll_voters (manage_token_sha256);
CREATE INDEX IF NOT EXISTS idx_plan_date_poll_voters_poll ON plan_date_poll_voters (poll_id, created_at);

-- One answer per guest per option. No row = no answer for that option.
CREATE TABLE IF NOT EXISTS plan_date_poll_votes (
  id varchar PRIMARY KEY,
  voter_id varchar NOT NULL REFERENCES plan_date_poll_voters(id) ON DELETE CASCADE,
  option_id varchar NOT NULL REFERENCES plan_date_poll_options(id) ON DELETE CASCADE,
  answer varchar(8) NOT NULL,     -- yes | maybe | no, app-enforced
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_date_poll_votes_voter_option ON plan_date_poll_votes (voter_id, option_id);
CREATE INDEX IF NOT EXISTS idx_plan_date_poll_votes_option ON plan_date_poll_votes (option_id);

-- Not added on purpose:
--   any column on trips (picking uses the existing date change, which stamps dates_confirmed_at);
--   a status column (open/closed is closed_at; "voting closed" is closes_at compared on read);
--   stored counts or a stored winner (computed on read; only the owner's pick is stored);
--   a link from a voter to plan_share_rsvps (a vote is not a reply; the two stay separate).
