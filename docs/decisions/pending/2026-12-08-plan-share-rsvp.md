# 2026-12-08-plan-share-rsvp

Shareable plan link, RSVPs and hearts: Batch 1 decisions. Behaviour approved Dec 8 2026, and the
migration 475 SQL in section 4 of `deepseek-rebuild-pack/plan-share/DESIGN-PLAN-SHARE.md` approved the
same day. The approvedBy column is deliberately not filled with a name in this repository.

| # | Decision | Approved choice | Approved | approvedBy |
|---|---|---|---|---|
| D1 | The old share rail (`POST /api/trips/:id/share`, `/trips/shared/:token`, 90-day, no off switch) | Leave it running and untouched so links people already sent keep working. Repoint the client callers to the new rail. The old POST is not retired in these batches. | Dec 8 2026 | - |
| D2 | Does the public page show any price? | No prices at all. The new page is stricter than the old rail. | Dec 8 2026 | - |
| D3 | Do friends see non-public items? | Keep FD-4: only `source_class = 'public'` items are named, the rest are counted. The plan title, dates and city always show. | Dec 8 2026 | - |
| D4 | Share token stored plain or hashed? | Plain `token` column for the share link, so the owner can copy the link again. Friend-held secrets are stored only as SHA-256. | Dec 8 2026 | - |
| D5 | Do friends see who else is going? | Counts only. Names go to the owner only. | Dec 8 2026 | - |
| D6 | `party_size` on an RSVP | Include, default 1, cap 20. | Dec 8 2026 | - |
| D7 | Collect email and marketing opt-in? | Build the fields, but show them only when platform flag `plan_share_email_fields` is on (default off). No live mail in these batches. | Dec 8 2026 | - |
| D8 | Group-travel group checklist | Batch 3 feeds the Who's coming chip and the roster. A real group checklist panel on group travel is a separate ask. | Dec 8 2026 | - |
| D9 | Headcount to Optimize group size | Owner tap only, group-travel boards only, never automatic. | Dec 8 2026 | - |
| D10 | Hearts feed Optimize behind `selection_profile` | Yes, same flag, plus a floor of 3 distinct voters before any heart signal reaches a prompt. | Dec 8 2026 | - |
| D11 | Owner of the link: guest plans and ready-made authoring trips | Not shareable (404). A guest plan becomes shareable after the traveler claims it. | Dec 8 2026 | - |
| D12 | Venue street address on the public page | Withheld. Venue name only. | Dec 8 2026 | - |
| D13 | Public page URL | `/plan-share/:token` (page) and `/api/plan-share/:token` (API). | Dec 8 2026 | - |
| D14 | Who's-coming chip on group travel | Shows `{going} going` from link RSVPs when the link is on and at least one RSVP exists; otherwise the existing travel-party figure. The two populations are never added together. | Dec 8 2026 | - |
| D15 | Caps | RSVPs per plan capped at 500; hearts per voter per plan capped at 60. App-enforced. | Dec 8 2026 | - |

## Batch 2 implementation rows

| # | Decision | Choice | Approved | approvedBy |
|---|---|---|---|---|
| B2-1 | Which boards ask per-event RSVP questions | `hosted_events`, `celebrations` and `moments`. `trips` and `group_travel` refuse an event answer. | Dec 8 2026 | - |
| B2-2 | Where a dietary note is accepted | `hosted_events` and `celebrations` only; dropped everywhere else. Owner-only. | Dec 8 2026 | - |
| B2-3 | The friend's manage key | A random 32-byte key returned once; only its SHA-256 is stored; it travels in `X-Plan-Share-Manage`, never the path or query. | Dec 8 2026 | - |
| B2-4 | Remove after the link is off or expired | Allowed. Edit and create need a live link with replies open. | Dec 8 2026 | - |
| B2-5 | Reply cap | 500 per plan, checked under a lock; 409 `rsvp_cap`. | Dec 8 2026 | - |
| B2-6 | Owner reply list and deletes | Owner tier before any read, no-store. Deletes are scoped to the plan and write a count-only audit row. | Dec 8 2026 | - |
| B2-7 | How link replies join the guest list | One row per reply with key `rsvp:<id>`, never merged by email; `maybe` is a roster value. | Dec 8 2026 | - |
| B2-8 | Retention cutoff | Replies and hearts are erased N days after the plan's `end_date` in the plan's own zone; N is the admin setting with no code default. | Dec 8 2026 | - |

Migration: `server/migrations/475_plan_share_rsvp.sql`. Batch 1 ledger: `REPORT-PLAN-SHARE-1.md`.
