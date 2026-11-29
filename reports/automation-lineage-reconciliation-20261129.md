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

Final proof results and the new A15-only strict receipt will be recorded after the
two-clean → REFINE → two-clean sequence. No current receipt is claimed yet.

## Scope limits

Only batch 3a is implemented here. The seven scoped gaps, area batches, and Leon's
build/defer/drop decisions remain later work. No BOTH MISSING row or J01 is built.
Migrations 446/447 remain local and unregistered, with no migration file in this PR.
No production/shared database, real provider, Secrets operation, main push,
merge, publish, or deployment is authorized or performed.
