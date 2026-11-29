# Automation lineage reconciliation — 2026-11-29

## Controlling lineage ruling

Nov 26 lineage lost; superseded by 20261129 reconcile

Surviving aggregate bundle SHA-256:
`2d41dbbe394b6b79838a70077ec3d7440cf05bfa0af57341c4c7c7d1fbe31968`.
This identifies surviving source lineage, not a replacement for lost receipts.
The Nov 26 package and receipts are declared lost. They are not recreated,
backfilled, or used to certify any row in this PR.

A row is **BUILT only with a strict receipt from this reconcile or later**.
The following 42 unrecovered lineage IDs are **UNVERIFIED**, not BUILT:

A07, A08, A09, A10, A11, A12, A22, A24, A25, A26, B12, B15, B18, E15,
F04, F10, F15, G02, G03, G05, G07, G08, G09, G12, H01, H02, H04, H05,
H06, H07, J01, J06, J08, J13, J19, J22, J30, J35, J39, X02, X07, X09.

No inherited BUILT labels or historic receipt objects are imported onto main.
The surviving register remains source material rather than current certification.

## Batch 3a — A15 only

Base: `origin/main` at `153d12c99b545531fa4f7dd53039039101314b64`.
Branch: `work/a15-atomic-claim-20261129`.

Main did not contain the A15 producer, delivery implementation, or A15 tests.
The user approved porting the A15 baseline plus the race correction. Only the
A15-owned hunks from surviving commit
`b2f657d3d3ec79f7699e64693aa80e9523fc3e8f` were integrated; generated security
inventories and the old flow-tracker changes were not imported.

The A15-only baseline on current main passed the original nine focused tests.
Therefore this PR does not claim the historical failure was reproduced on main.
Current main does not contain the other branch's duplicate specialized-completion
logger. This port keeps one A15 outcome logger instead of importing that duplicate.

The claim now requires `status = 'pending'` for A15 in both immediate and scheduled
delivery. The atomic update's returned row is the authority to send. Holds and
proven pre-handoff retries normalize to pending without granting ownership.
Expired started intents and requeued accepted outcomes become terminal manual
review rows, never automatic second handoffs. No table or column is added.

The original A15-5 and A15-9 expectations are retained. A15-5 now also holds the
winning sender open while ten events and a drain compete. A15-8 tests both the
retry delay and ten-way competition after a proven pre-handoff failure.
A15-10 tests recovery of expired started and requeued accepted outcomes.
Each scenario removes its own outbox obligations before a later drain runs.

## Verification

**A15: BUILT, with a new STRICT receipt from this reconcile only.**
Receipt: `reports/automation-a15-strict-receipt-20261129.json`.
Tested implementation commit: `e71c5342f37b694116503e98c916d4ae9ffd7569`.

Two-clean → REFINE → two-clean completed:

| Round | Passed | Failed | Skipped | Cancelled |
|---|---:|---:|---:|---:|
| 1 | 75 | 0 | 0 | 0 |
| 2 | 75 | 0 | 0 | 0 |
| 3 | 75 | 0 | 0 | 0 |
| 4 | 75 | 0 | 0 | 0 |

Every round ran the complete `auth-three-defects.db.test.ts`,
`email-outbox.test.ts`, and `email-single-exit.test.ts` files, with no name
filter, skip, quarantine, or relaxed assertion. A15-5 retained the one-handoff,
stable-key, one-attempt and one-sent-decision checks. A15-9 retained exactly three
uncertain-result decisions across its three variants and no second handoff.
There are 14 A15-owned tests per round, including the original nine, the added
recovery case, three primitive tests, and the unchanged-allowlist test.

Each round used a fresh clone of the owned local PostgreSQL fixture database,
listening only on `127.0.0.1:55445`, with an owned schema and preserved constraint
identities. The test process inherited no workspace secrets; it used only an
explicit local database URL and synthetic test configuration. All sender/provider
calls were intercepted by the test seams. There were zero real provider events.
This is build verification, not a real-delivery receipt.

REFINE after rounds 1–2 checked the pending-only atomic claim, due-time retry
gates, durable uncertain-state recovery, unchanged idempotency key, absence of
duplicate completion logging, and fixture ownership. No source changes were
needed between rounds 2 and 3.

Full TypeScript checks report the same **102 existing diagnostics** on the main
base and this branch. The file/line/column/diagnostic-code multiset is identical;
none are in the eight changed source/test files. The ceiling was not changed.
Decision-guard lint and `git diff --check` passed. The changed-path pin grep for
`client/src/`, `shared/`, `playwright/`, and `e2e/` found no changes. No migration
files changed.

During test development, a full-suite run exposed other owned registration
fixtures being picked up by the new scheduler-overlap test. Fixture cleanup was
corrected without changing its assertions. A separate early unit invocation
inherited a production environment flag and failed a Stripe startup guard; the
final four rounds used a clean process environment. Neither development run is
counted as a clean proof round.

## Scope limits

Only batch 3a is implemented here. The seven scoped gaps, area batches, and Leon's
build/defer/drop decisions remain later work. No BOTH MISSING row or J01 is built.
Migrations 446/447 remain local and unregistered, with no migration file in this PR.
No production/shared database, real provider, Secrets operation, main push,
merge, publish, or deployment is authorized or performed.
