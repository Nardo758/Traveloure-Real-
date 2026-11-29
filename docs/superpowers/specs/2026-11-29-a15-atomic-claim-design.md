# A15 single-winner delivery design

## Goal

Make the existing-account notice handoff single-winner under concurrent delivery
events. A15-5 must observe exactly one provider-stub handoff with the stable
outbox-row idempotency key. A15-9 must observe one uncertain-result decision for
each of its three failure variants, with no second handoff or second obligation.
Neither test may be skipped, quarantined, or weakened.

## Repository and lineage constraints

`origin/main` at `153d12c99b545531fa4f7dd53039039101314b64` does not contain the A15
notice implementation or A15-5/A15-9 tests. The PR will be based on this main
commit and will port only the A15 baseline needed to exercise the fix; unrelated
email, automation, or lineage-reconcile changes will not be copied.

The off-repository report states: “Nov 26 lineage lost; superseded by 20261129 reconcile”
and include aggregate bundle SHA-256
`2d41dbbe394b6b79838a70077ec3d7440cf05bfa0af57341c4c7c7d1fbe31968`. The 42
unrecovered lineage IDs remain UNVERIFIED, not BUILT. No receipt will be
recreated or backfilled.

## Delivery flow

1. Keep the notice in the existing `email_outbox` table; add no tables, columns,
   or migrations.
2. Claim a due A15 row with one conditional database update whose predicate
   requires `status = 'pending'` and whose `RETURNING` row is the only authority
   to call the sender. Competing workers that update zero rows return without
   sending.
3. Preserve the stable idempotency key derived from the outbox row.
4. Retry only outcomes proven to occur before provider handoff. Persist an
   uncertain post-handoff outcome as manual review and make it ineligible for
   automatic retry.
5. Emit one settled decision from the winning path. Remove duplicate logging
   across the A15-specific and shared outbox completion layers without hiding
   either successful or uncertain outcomes.

This replaces any assumption that a prior read or an in-process lock is the
delivery claim. Database state remains authoritative across processes and
restarts.

## Approaches considered

- **Atomic conditional outbox claim — recommended and approved.** Uses the
  existing row and database as the cross-worker single-winner boundary; preserves
  durable intent and has no schema cost.
- **PostgreSQL advisory lock around the send.** It serializes workers but holds a
  database lock across the provider call and still requires durable recovery
  state.
- **New claim table or schema constraint.** Not selected; the user prohibited
  new schema changes during the migration freeze.

## Scope

- Port only the A15 notice producer, sender integration, delivery logic, and
  A15-owned provider-free tests from surviving lineage onto this branch.
- Keep other failed or waiting rows and later batches out of this PR.
- Add exactly one single-line pending decision row under
  `docs/decisions/pending/`, following the repository's ledger-file convention.
- Keep receipts, proof logs and the lineage report in App Storage under
  `automation-lineage-reconcile/2026-11-29/a15-pr2140/`, not in the repository.
  The report records the lost-lineage statement and the 42 UNVERIFIED IDs.
- Retain the required twelfth producer and pin all twelve IDs in the producer
  boundary test. The notice subject and both body variants are DRAFT strings in
  the PR body until Leon stamps them; do not mark the PR ready before that stamp.
- No push to `main`, publication, deployment, production database access,
  Secrets changes, or edits to migrations 446/447.

## Verification and PR

Run the focused A15 database test file on an owned local PostgreSQL database with
the sender stubbed. Require A15-5 and A15-9 to pass, then run the full A15 set
four times with no failures and no skipped A15 tests. Check the diff and
`client/src`, `shared`, `playwright/`, and `e2e/` for unintended changes. Stage
with `git add -A`, verify a clean status after commit, push only this branch, and
update the pull request against `main`. Keep it draft until both CI is green and
Leon has stamped the DRAFT strings listed in the PR body.
