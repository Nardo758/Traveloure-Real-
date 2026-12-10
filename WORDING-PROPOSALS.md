# Wording proposals

All strings below show their review status. Leon approves wording separately.

## Admin Market Builder

- `invalid`: Check the city, country, time zone and budget. - Approved, Dec 8 wording round.
- `zone_mismatch`: This city already has a different time zone. - Approved, Dec 8 wording round.
- `active_exists`: A run is already active for this city. - Approved, Dec 8 wording round.
- `no_stages_registered`: No builder stages are available. - Approved, Dec 8 wording round.
- `not_allowed`: This action is not allowed for the run's current state. - Approved, Dec 8 wording round.
- Tokyo preset button: Tokyo (Asia/Tokyo). - Approved, Dec 8 wording round.

## Planning board (feat/planning-board, Dec 10)

Approved by Leon, Dec 10 (in code as stamped, client/src/lib/r3-readiness.ts):
- P1 `Before you finalize` - Approved, Dec 10.
- P2 `{n} to book` - Approved, Dec 10.
- P3 `{n} without a time` - Approved, Dec 10.
- P5 `{n} overlapping` - Approved, Dec 10.
- P6 `Ready to finalize.` - Approved, Dec 10.
- P8 `To book` - Approved, Dec 10.
- P11 `Move to a day` - Approved, Dec 10.

Held, not in code: P4 `{n} too tight` (waits for transport legs), P12 `Nearby` (waits for area data).

UNAPPROVED (changes to existing wording, in code now, need a stamp or a revert):
- Finalize, nothing changed, version known: `No changes since v{n}. Nothing new to finalize.` Was the same sentence joined by a long dash, which the house rules forbid. UNAPPROVED.
- Finalize, nothing changed, version unknown: `Nothing new to finalize.` Was `No changes since v? ...`. UNAPPROVED.
- "What you've told us" strip, party of one: `1 traveler`. Was `1 travelers`. UNAPPROVED.
- `Couldn't remove that`: same words, now an inline bar at the foot of the board and no longer a toast. UNAPPROVED placement.
- Book chooser, opened from one stop's Book link: `How do you want to book {stop}?` Was the plan-wide "You're set — how do you want to book it?" for a single stop too. The plan-wide heading is unchanged. UNAPPROVED.
