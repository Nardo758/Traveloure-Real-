CHANGES-PLANNING.md
Branch feat/planning-board, worktree Traveloure-worktree-planning. Written by Claude, 2026-12-10.
Files edited only. No git commands, no npm install, nothing deleted.

WHAT WAS CHECKED, AND HOW
- Type check: tsc over PlanningSurface.tsx and everything it imports (which covers every file edited here): 0 errors.
  This was a scoped run from a Linux shell, NOT the full `npm run check`. The 102 baseline is not re-measured.
- New test file: 16 of 16 pass, run from a Linux shell by compiling with tsc and running with node. It was NOT run
  through `tsx --test` (the worktree's esbuild is the Windows build). Run `npm test` on Windows to confirm.
- NOT run: build, check:mutation-auth, coverage, orphan check, mojibake check, Playwright, the app itself.
  No route or server file changed, so the mutation-auth manifests should be unaffected.

FILES TOUCHED
New
- client/src/lib/r3-readiness.ts: readiness counts, booking state, Finalize gate, move variables, removal-on-close
  request, approved strings P1 P2 P3 P5 P6 P8 P11.
- client/src/components/r3/ReadinessLine.tsx: the "Before you finalize" line.
- client/src/lib/__tests__/r3-readiness.test.ts: 16 tests (counts, booking state, strings, Finalize gate, move,
  removal on close, checklist time zone, dead controls).
- CHANGES-PLANNING.md: this file.
Edited
- client/src/pages/r3/PlanningSurface.tsx: everything below is mounted or wired here.
- client/src/components/r3/DaysBoard.tsx: "To book" pill and Book link; "Move to a day" on idea cards (replaces the
  dead More button); `onlyDay` so a phone shows one section; move passes the picked time separately.
- client/src/components/r3/PhoneDays.tsx: "To book" pill and Book link; "Move to a day" on idea cards; the Add button
  now opens the picker (it had no handler) and is drawn only for the editor; a booked stop now shows the booked
  refusal in the move sheet (it passed booked=false); data-stop-id on the card.
- client/src/components/r3/HourBoard.tsx: "Move to a day" on idea rows.
- client/src/components/plan/MoveStopSheet.tsx: useMoveStop accepts the stop id per call (body.itemId), so one hook
  serves the whole board. Existing callers are unchanged.
- client/src/lib/queryClient.ts: buildHeaders is exported (was module-private). No behavior change.
- client/src/components/plancard/SlipRail.tsx: the "Plan unchanged" message loses its long dash and the "v?" case.
- playwright/tests/r3-surface.spec.ts: one line, r3-map-browse now expected absent.
- package.json: the new test file added to the "test" script. No dependency change.
- WORDING-PROPOSALS.md: the planning board section.

REVIEW FIXES 1 TO 8
1. Dead controls. REMOVED: the three header More buttons, the strip's "Change", the "Next:" action for party, stay and
   flight (dates keeps its working action), "Browse nearby" on the board map, the idea card's More. WIRED: the desktop
   view pills (Days and map / Days only / Map only now switch the view; Calendar is not drawn, it has no destination),
   the phone Add button.
   Leon to rule: removing was the safe reading of "wire or remove". Say which of these should come back with a
   destination. With its action gone, a party, stay or flight question shows the sentence and Skip only.
2. Moves. PlanningSurface.handleMove is now useMoveStop: shared headers, plan re-read, the existing failure message.
   The raw fetch, the silent failure and the "next day" fallback are gone. A picked time is sent only when picked.
3. Finalize. The two Finalize buttons are hidden from anyone who is not the owner and are off on a finalized plan.
   The header Optimize is off for non-editors. NOT changed: Finalize still finalizes first and opens the chooser on
   success. That flow is ratified; changing it needs a ruling.
4. Removal on close. The close-time DELETE now carries the shared headers, also fires when the board unmounts (in-app
   navigation), and clears its timer. A failed removal shows inline, not as a toast.
5. Phone on occasion layouts. Group travel on a phone now gets the day strip and one day at a time (DaysBoard with
   onlyDay), keeping fixed rows, who badges and Add.
6. Copy. See WORDING-PROPOSALS.md (four UNAPPROVED items).
7. Checklist day. Uses the plan city's date (machineDayIn) and no longer UTC.
8. Expert link. "Get help from a local expert" now goes to /experts?tripId=..., which that page already reads. The
   plain trip header gains the same link for the owner on desktop. Not added to the phone trip header (no room
   without a layout ruling).

IMPROVEMENTS 1 TO 3
1. Readiness line. Under the header on every layout, Corporate Events included. Chips: to book, without a time,
   overlapping. All zero reads "Ready to finalize.". Shown to the editor of a dated, unfinalized plan with at least
   one stop in a day. While quotes load the to-book chip is omitted and "Ready" is never claimed. Each chip scrolls
   to the first stop it means; on a phone it opens that day first.
2. Booking state. "To book" pill plus a Book link on day-column and phone stop cards, owner only. The link opens the
   existing Finalize chooser scoped to that one stop; it does NOT finalize the plan. "No booking needed" is counted
   and never drawn. Guests see "Booked" only (unchanged behavior). No link in waitlist mode or with no dates.
3. Moving ideas. "Move to a day" on idea cards on the day board, the hour board and the phone, through the existing
   move sheet and useMoveStop. "Nearby" is not built.

KNOWN GAPS, STATED PLAINLY
- The hour board (one evening) and the event board (Corporate Events) do not draw the "To book" pill: their rows are
  built from line models, not stop cards. Their stops are still counted in the readiness line. The chip's scroll
  only lands where a stop carries data-stop-id (day board and phone cards).
- Idea move assumes the existing item PATCH with { dayNumber } moves an idea into a day (the add picker creates ideas
  with dayNumber null). I did not run it against a database.
- The Finalize chooser's heading is written for a whole plan; opened from one stop it reads the same.
- The trip header now holds Versions, three pills, the expert link and Share: check for wrapping at 1024.

WHAT TO VERIFY ON WINDOWS
1. npm run check (expect 102), npm run build, check:mutation-auth, coverage, orphans, mojibake, npm test.
2. Playwright r3-surface and r3-surface-occasions: any spec that expected a removed control.
3. Owner, dated group plan at 1280 and 390: line, pills, Book link opens the chooser for one stop, chips scroll.
4. Guest and expert on the same plan: no Finalize, no line, no "To book".
5. Move a stop, move an idea, move a booked stop on a phone (refused), force a failure (message shows).
6. Remove a stop then navigate away inside the app before 10 seconds: it is gone on return.
7. A finalized plan: Finalize is off.
8. Checklist due dates on a Kyoto plan in the US evening.

STRAY FILE, PLEASE DELETE
- tsconfig.plancheck.tmp.json in the worktree root. I created it for the scoped type check and my shell is not
  allowed to delete files. It is not referenced by anything. Do not commit it.

WINDOWS VERIFICATION (DeepSeek, 2026-12-10) — WHAT RAN, WHAT IT SAID
- Deleted tsconfig.plancheck.tmp.json. It is not committed.
- npm run check: 102 errors, exactly the 102 on clickthrough at 735449a05. build: pass (bundle D0eKATiX).
  npm test: 23/23 (the 7 old + the 16 new, through `tsx --test` on this machine). test:vitest: 31/31.
  check:mutation-auth and check:mutation-auth-coverage: pass. test:mutation-auth: fails 2 cases, 779 vs 769 —
  identical at 735449a05, so pre-existing. test:mutation-auth-coverage: 8/8. Orphan check: 29 orphans, the same
  29 as base (the new test is reachable). Mojibake: none in any file touched here. Guard battery: 79 pass / 15 fail,
  the same 13 guards that fail at 735449a05.
- Playwright r3-surface: the P0 test now runs to the map-tile wait and times out there (this machine's map answers
  AuthFailure, so `.leaflet-tile-loaded` never appears). Two assertions were wrong regardless and are fixed:
  `r3-map` was 0px wide (see FIX 1), and the width assertion measured a `main` this page does not have.
- Idea move: against the local database, "Move to a day" on an idea sent dayNumber 2 and the row now has
  day_number 2 (read back, and it survives a reload). The assumption in "Known gaps" holds — no fix was needed.
- The trip header does NOT wrap at 1024: one row, 576px of controls inside a 1000px header, no horizontal scroll.
- Captures (1280, 1024, 390; owner and guest; mixed and all done) were taken with a throwaway harness, not committed.
  The guest shot is looks-only: the plancard response's tripRole is rewritten to "guest", the convention
  r3-surface.spec.ts:551 already uses. A guest draws no Finalize (the one in the DOM carries `hidden`), no line,
  no "To book", no Book link, no expert link, no "Move to a day".

FIXES MADE ON WINDOWS (two)
1. client/src/pages/r3/PlanningSurface.tsx: the days column is `flex min-w-0 flex-1 flex-col gap-3`, not
   `flex w-full flex-col gap-3`. With `w-full` the map sibling (`min-w-0 flex-1`, basis 0) got 0px, so "Days and map"
   drew the map as an 8px strip and its caption ran one character per line. At root the bug is base's (735449a05 has
   the same `w-full`), but this branch is what makes the pills real and the view reachable.
2. playwright/tests/r3-surface.spec.ts: the content-width assertion measures `r3-surface` (1152px, >1100) instead of
   a `main` element this page does not render. The intent — the rail never squeezes the board — is unchanged.

REVIEW ROUND 2 (DeepSeek, 2026-12-10) — CLAUDE'S FINDINGS, FIXED
1. The plain trip header no longer carries "Get help from a local expert": the Optimize card below already has it
   (`r3-optimize-expert`). The occasion header keeps its own link.
2. Days and map at 1280: the days area scrolls sideways, and a fade on the right edge marks the days that are
   off-screen — it shows only while there is more to the right and is gone at the end. The map width rule is
   untouched. Measured: 558px client / 756px scroll, 48px fade, last column fully visible at scrollLeft 198.
3. The readiness line moved from the top of the page to directly above the days (desktop: above the board, 390:
   above the day strip, under the Days/Map tabs). A layout that draws no days keeps it at the top.
4. Readiness chips take the board's neutral fill (`--r3-board-col`), not lilac; the overlapping chip keeps coral text.
5. The Book chooser opened from one stop reads "How do you want to book {stop}?"; the plan-wide heading is unchanged.
   Listed in WORDING-PROPOSALS as UNAPPROVED.
6. Step 6 verified in a browser: Remove, then leave in-app before the 10s undo — the DELETE fires on unmount and the
   stop is gone after a reload. Step 5 verified: a forced PATCH failure shows "Couldn't move that stop"; a booked
   stop's phone sheet shows "This stop is booked. Change the booking to move it." (the sheet's `booked` prop is fed
   by a looks-only response stub, because dev fixtures deliberately seed no paid booking).
   One limitation found, not fixed: `durationMinutes` never reaches the plancard, so the overlap test can only fire
   when a reservation starts at a stop's own start minute; a window overlap is not detected.


