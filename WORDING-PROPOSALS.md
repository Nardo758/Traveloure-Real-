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

UNAPPROVED: none outstanding (the five below were stamped on Dec 10).

Approved by Leon, Dec 10 (round 2; these were listed as UNAPPROVED and are now stamped):
- Finalize, nothing changed, version known: `No changes since v{n}. Nothing new to finalize.` - Approved, Dec 10.
- Finalize, nothing changed, version unknown: `Nothing new to finalize.` - Approved, Dec 10.
- "What you've told us" strip, party of one: `1 traveler`. - Approved, Dec 10.
- `Couldn't remove that`, inline at the foot of the board rather than a toast. - Approved, Dec 10.
- Book chooser, opened from one stop's Book link: `How do you want to book {stop}?` The plan-wide heading is unchanged. - Approved, Dec 10.

## Planning facts and travel time (feat/planning-board, Dec 10)

Approved by Leon, Dec 10 (the pack's strings F1-F30):
- F1 `Change {fact}` - Approved, Dec 10.
- F9 `{day} is no longer in your trip. Its {n} stops move to Ideas.` - Approved, Dec 10.
- F10 `Nothing is removed. You can move them to a day again.` - Approved, Dec 10.
- F11 `{stop} is booked on {day}. Change the booking before you change these dates.` - Approved, Dec 10.
- F12 `Your stops keep their days.` - Approved, Dec 10.
- F13 `You changed your dates. {n} stops moved to Ideas.` - Approved, Dec 10.
- F14 `See them` - Approved, Dec 10.
- F4 `Who's coming?`, F5 `Adults`, F6 `Children` - Approved, Dec 10 (drawn by the existing party panel).
- F2-F3, F7-F8, F15-F30: approved, not drawn by section 1's strip work.

UNAPPROVED (minted here; the drawn strings above came from the pack):
- Where sheet title: `Where are you going?`
- Where sheet failure: `Couldn't save where you are going.`

Held: a child's age (F7/F8) is NOT asked. No column holds it, and this lane may not migrate; the SQL is in the report for Leon, unapplied.

## Plan landing (feat/planning-board, Dec 10)

Approved by Leon, Dec 10 (the landing pack's strings L1-L12):
- L1 `Pick a city and your board opens with its days ready to fill.` - Approved, Dec 10.
- L2 `Look around first` - Approved, Dec 10.
- L3 `Start with what you already know: a booking, a place or an idea.` - Approved, Dec 10.
- L4 `Add a stop` - Approved, Dec 10.
- L5 `Pick from your ideas ({n})` - Approved, Dec 10.
- L6 `Day {n} of {total}` - Approved, Dec 10.
- L7 `YOU ARE INVITED` - Approved, Dec 10.
- L8 `Are you coming?` - Approved, Dec 10.
- L9 `Next: when are you going?` - Approved, Dec 10.
- L10 `Next: who's coming?` - Approved, Dec 10.
- L11 `Next: where are you staying?` - Approved, Dec 10.
- L12 `Next: how are you getting there?` - Approved, Dec 10.

UNAPPROVED: none minted by the landing work.

## Held ideas 12, 15 and 17 (feat/planning-board, Dec 10)

Idea 12, Finalize opens the chooser first (approved Dec 10):
- The chooser's own heading is reused: `How do you want to book {stop}?` (approved) and the plan-wide heading.
- UNAPPROVED (minted): the server's refusal for a path it does not know: `Choose how you want to book it`.

Idea 15, one booking count per plan (approved Dec 10):
- UNAPPROVED (minted): `All booked` - the plan-wide state when no stop is left to book. `{n} to book` is P2, already approved.

Idea 17, guests see who's coming (approved Dec 10):
- UNAPPROVED (minted): owner switch label `Show who's coming to guests`, and the guest list's heading `Who's coming`.

## Plan landing v2 (feat/planning-board, Dec 10)

Approved by Leon, Dec 10 (the v2 pack's strings V1-V4):
- V1 `Waitlist` - Approved, Dec 10.
- V2 `Open` - Approved, Dec 10.
- V3 `Tap a city to start your plan.` - Approved, Dec 10.
- V4 `Pins appear as you add stops.` - Approved, Dec 10.

Retired by v2: L2 `Look around first`. Removed wherever it was drawn.

## Planning facts, sections A and B (feat/planning-board, Dec 11)

Approved and used as drawn: F2/F3 `2 adults, 1 child` (the Who chip), F4 `Who's coming?`, F5 `Adults`, F6 `Children`,
F16-F22 on the flights sheet. Reused, existing: `What you've told us` (now drawn as the card's label), `Next:`,
`Skip`, `Save`, `Cancel`, `Time`.

UNAPPROVED:
- `Date` - the label over both date fields on the flights sheet. The board draws it with no new-string mark, but it
  is not in F1-F30 and the reservation sheet's own label is `Day`.

Not drawn, by ruling: F7 `Age of child {n}` and F8 `Ages help us show what suits them.` (child ages are not approved).

## Pets on the planning party sheet (feat/planning-board, Dec 11, follow-up)

UNAPPROVED:
- `Pets` - the stepper row's label on "Who's coming?".
- `Kind of pet` - the label of the field shown once there is a pet.
- `{n} pets` / `1 pet` - the Who chip when no kind is stated ("2 adults, 1 pet").
- `1 {kind}` / `{n} {kind}s` - the Who chip with a kind ("2 adults, 1 dog", "2 adults, 2 dogs"). The kind is the
  traveler's own word, lower-cased; more than one of a kind that is not one plain word reads `{n} pets`.

Reused, existing: `e.g. dog` (the occasion form's placeholder).

## Stop cover photos and live source details (feat/planning-board, Dec 11)

UNAPPROVED (all on the stop sheet unless said):
- `View details` - the link to our own Details page for the stop.
- `Pickup and transport` - the label over the pickup and transport lines.
- `Transport included` / `Transport not included`
- `Hotel pickup` / `Station pickup` / `Meeting point` / `Shuttle` - the pickup type, alone or as `{type}: {place}`.
- `Pickup: {place}` - a pickup place with no stated type.
- `Meet at: {place}` / `Drop-off: {place}`
- `Duration` - the label of the duration row.
- `From {price}` - a partner event whose price is a range.
- `View photo` - the accessible name of the cover photo button.

Reused, existing: `Hours not checked yet`, `Hours`, `Price`, `About`, `By quote`, `Close`, the photo credit line
(`Photo: {author} / {source} · {licence}`) and the duration format (`1h 30m`).

## Adaptive AI planner, part 1 (feat/planning-board, Dec 11)

No string is drawn by this part: the preview endpoint returns counts and codes, and no screen reads it yet.
Two labels live in the shared contract for the screens that will:
- `Pickup included` - the leg into a stop with hotel pickup. From Leon's Dec 11 brief; UNAPPROVED until confirmed as wording.
- `Hours not checked yet` - reused, existing (Q7).

## Adaptive AI planner, part 2: the button and the pre-pay preview card (feat/planning-board, Dec 11)

UNAPPROVED, from board-adaptive-ai-planner (A numbers are the board list's):
- A1 `Build my plan · {price}` / A2 `Build around {anchor} · {price}` / A3 `Fill the gaps · {price}` - the adaptive button. The full state reuses `Optimize · {price}`.
- A4 `What this run will do`
- A5 `Builds a first plan for your {n} days in {city}: stops, meals and an order that works.` (also `1 day`)
- A6 `Builds your days around {anchor}. {anchor} stays where it is.`
- A7 `Fills {n} open slots and {m} meals around the stops you picked.` (also `1 open slot`, `1 meal`)
- A8 `Checks the order, travel times and closing times of your {n} stops.`
- A9 `Kept` / A10 `Added` / A11 `Checked`
- A12 `Nothing to keep yet.`
- A13 `{n} booked and {m} pinned stops stay where they are.`
- A14 `Your {n} stops stay on their days.` (also `Your 1 stop stays on its day.`)
- A15 `About {n} stops and {m} meals.`
- A16 `Travel times between stops.` / A17 `Opening and closing times, where we have them.`
- A18 `{n} stops clash with a closing time.` (also `1 stop clashes with a closing time.`)
- A19 `Where stops come from` / A20 `Our catalog first, then sites we index, then Google. Each stop says which.`
- A24 `One payment for this run. You see every change and can undo it.`
- A25 `Pay {price} and build` / A26 `Pay {price} and fill`
- A27 `Add dates so we know how many days to build.`

UNAPPROVED, not on the board list (added by the build):
- `{anchor} stays where it is.` - the Kept row on an anchored plan with nothing booked or pinned (the second sentence of A6, alone).
- `Pay {price} and optimize` - the preview's Pay action on a full plan. The board gives no Pay string for that state.
- `Pickup included` - now drawn on the hour list's leg line into a stop with hotel pickup (logged under part 1).

Reused, existing: `Not now`, `Get help from a local expert`, `Optimize`.
Note: the price is printed by the app's existing money formatter, so it reads `$7.00` and, under a Trip Pass, `$0.00`.

## Adaptive AI planner, part 3A (server: paid run, undo, stop sources, area anchor) - Dec 11 2026

Board strings used as written (stored on the stop as `source_label`, or returned by the server):
- A21 `Traveloure catalog` / A22 `From {site}` / A23 `Found on Google`
- A27 `Add dates so we know how many days to build.` (run refused, dates not set)
- `Hours not checked yet` (already logged under part 1; returned on each added stop without checked hours)

UNAPPROVED, not on the board list (server messages added by the build):
- `The 10 seconds to undo this run have passed. Your plan stays as it is now.` - undo after the window (409).
- `There is nothing to add or move on this plan right now. You have not been charged.` - a run with nothing to do (409).
- `Only the plan's owner can run the AI planner.` - run, undo or area anchor by someone who is not the owner (403).
- `Pick a neighborhood in this plan's city.` - an area anchor that is unknown or in another city (400).
- `From a site we index` - the stored source label when an indexed site has no name on record.

## Adaptive AI planner, part 3B (client: run, payment, what changed, Undo, anchor, slots, badges) - Dec 11 2026

Board strings used as written:
- A29 `An area` / A34 `Event` / A35 `Area` (plan-around row on the preview card)
- A39 `Morning` / A40 `Afternoon` / A41 `Evening` / A42 `Open slot` / A43 `Add lunch` / A44 `Add dinner` (slot chips on a day)
- A48 `Your plan is built. {n} stops added, {m} moved.` / A49 `{n} gaps filled. Your stops did not move.`
- A51 `What changed` / A52 `Moved` / A53 `{from} to {to}` / A54 `Booked and pinned stops did not move.`
- A56 `Not on the map` / A57 `New`
- A21 `Traveloure catalog` / A22 `From {site}` / A23 `Found on Google` (source badge under a stop's name; the text is the stop's stored label)

UNAPPROVED, not on the board list (added by the build):
- `Included with Trip Pass` - in place of a price when a Trip Pass covers the run (button and preview).
- `Included with your Trip Pass. You see every change and can undo it.` - the payment line under a Trip Pass.
- `Free re-run` - in place of a price inside the 24 hours after a paid run.
- `Free re-run until {time}. You see every change and can undo it.` - the payment line inside those 24 hours.
- `Build now` / `Fill now` / `Optimize now` - the preview's action when nothing is paid.
- `No area` - the picker's choice that clears a picked area.
- `Undo · {n}s` - the Undo button with its countdown.
- `Run undone. Your plan is back as it was.` - after Undo.
- `Working on your plan` - the action while a run is in flight.
- `The run did not finish. You have not been charged.` - a run or undo that failed with no message from the server.
- `Done` - closes the what changed panel.
- `+ Morning` / `+ Afternoon` / `+ Evening` - the slot chips draw A39 to A41 with a plus sign in front.
- `Adding to: {day} {slot}` - the add picker's existing target line now carries the slot, for example `Adding to: Thu 1 Apr lunch`.

Reused, existing (the board's own reuse list): `Plan around`, `Staying`, `Undo`, `Added`, `Kept`.

Not built from the board: A28, A30 to A33, A36 to A38, A45 to A47, A50, A55.

## Board landing and the no-plan page (feat/planning-board, Dec 11 2026)

Approved strings used as written (Dec 10): L1 `Pick a city and your board opens with its days ready to fill.`,
L6 `Day {n} of {total}`, L7 `YOU ARE INVITED`, L8 `Are you coming?`, V1 `Waitlist`, V2 `Open`,
V3 `Tap a city to start your plan.`, V4 `Pins appear as you add stops.`

Reused, existing: `Plan a trip`, `Where to?`, `Day 1`, `0 stops`, `Days and map`, `Days only`, `Map only`, `Days`, `Map`,
`Today`, `Opening {month}`, `Join the {city} waitlist`.

UNAPPROVED, not on the board lists (added by the build):
- `YOUR PLAN` - the no-plan page's eyebrow. The board draws it; the string lists do not name it. It was `YOUR PLAN · TRIP`.
- `Today · {day}` - the heading of today's column on the desktop board, on the trip's dates. The phone strip already said this.

Retired: L2 `Look around first` is removed from the copy table. The no-plan page no longer says `Next:`, `Your plan`,
`What you've told us`, `Nothing added yet`, `Now open in {cities}.`, `All days` or `Browse nearby`, and it no longer
draws the Ideas column, Share, the menu or Finalize plan.

## Ideas 15 and 17, today mode's desktop NEXT card (feat/planning-board, Dec 11 2026)

Reused, approved or existing: `{n} to book` (P2), `NEXT`, `Day {n} of {total}` (L6), `Pins appear as you add stops.` (V4),
`Pins only. Numbers follow the days, left to right.`

UNAPPROVED, now in the build (the first three were logged Dec 10 as minted and are still unapproved):
- `All booked` - a plan row in the plan list when every bookable stop is booked.
- `Show who's coming to guests` - the owner's switch in the Share panel.
- `Who's coming` - the heading over the first names on the shared page.
- `If you answer Going, other guests see your first name. The rest of your reply is shown to the plan owner only.` - on the
  guest reply form while the switch is on. It replaces `Your reply is shown to the plan owner only.`, which stays as
  written while the switch is off.

## Plan legs and the getting-there rule (feat/planning-board, Dec 11 2026)

Approved strings used as written: N49 `Pickup included`, N50 `Make your own way`, N51 `Ask the provider`,
N52 `Too tight. Travel from {stop} takes {n} min.`, T12 `{n} min walk`, T13 `{n} min by train`, T16 `Over 1 hr`,
T19 `{time} from {place}`, T23 `{time} to pickup`, T24 `{time} to pickup at {place}`,
T25 `{time} to the meeting point in {area}`, T26 `Pickup at {place}.` (after `Included.`), T27 `Transport is included from there.`,
N40 `Not stated. Ask the provider.`

Reused, existing: `{n} min` (a leg with no walk or train mode), `est.` (a straight-line figure), and
`Travel time not checked yet` (Locked Decision 63, on a leg that cannot be timed).

UNAPPROVED: none minted. One placement to confirm: `Travel time not checked yet` now sits on the leg line after
`Make your own way` or `Ask the provider`, in the note color.

## Group date polls, part 1: server (feat/planning-board, Dec 11 2026)

Strings P1 to P59 were approved on board-group-date-polls. Part 1 is server only and uses one of them:
P46 `{stop} is booked for {date}. Change the booking before you pick these dates.` (the refusal on "Use these dates").

UNAPPROVED, for ruling Q3 (P30 must not promise an email in v1). Proposed replacement for P30:
`Optional. We only use it to reach you about this plan.`
Not used in code yet; the guest form is part 2.

Server refusal messages a client may show, all UNAPPROVED: `This plan already has an open date poll.`,
`This option has votes.`, `A poll needs at least 2 options.`, `Voting is closed.`,
`This poll has reached its vote limit.`, `The deadline is in the past.`

## Group date polls, part 2: client (feat/planning-board, Dec 11 2026)

Approved strings in use: P1 to P47, P49, P50, P52, P54 to P59 from board-group-date-polls, with P30 as the
line Leon gave in the part 2 brief: `Optional. We only use it to reach you about this plan.`
Yes / Maybe / Can't are the vote buttons (ruling Q10). All of them live in `client/src/lib/date-poll.ts`.

UNAPPROVED, new in this build (`DATE_POLL_DRAFT_COPY` in the same file):
- `Guests see the picked dates on the share link.` (confirm step, second sentence; the board draws it without a number)
- `The plan below is unchanged.` (under "Poll closed. No dates were picked."; the board draws it without a number)
- `Maybe: {names}` and `Can't: {names}` (owner results only, first names under each answer)
- `Set the event to start at {time}?`, `Set start time`, `Start time set to {time}.` (the one-press time offer after a pick, ruling Q1)
- `The plan owner` (used in place of the owner's first name when the share page has none)
- `Something went wrong. Please try again.`
- `Too many tries. Wait a few minutes and try again.`
- `This poll has reached its vote limit.`
- `This plan already has an open date poll.`
- `Pick a deadline that is still ahead.`
- `Check the dates on each option.`

## Plain-language search (feat/planning-board, Dec 11 2026)

APPROVED on the board (board-plain-language-search, S1 to S40) and used as drawn, in `PLS_COPY`, `PLS_FEED_STARTERS` and `PLS_PICKER_STARTERS` (`client/src/lib/plain-search.ts`) and the sentence builders in `shared/plain-language-search.ts`: S1 to S12, S14 to S35, S38 to S40.

Approved but NOT used in this build, with the reason:
- S36 `Search is not working right now. The filters below still work.` (rules run in the browser, so there is no failing call to report, ruling Q4)
- S37 `Tonight has passed in {city}. Showing tomorrow evening.` (under the Dec 8 tonight rule the window rolls at 4 am, so tonight never "passes")

UNAPPROVED, new in this build (`PLS_DRAFT_COPY` in the same file, and three lines in the shared sentence builders):
- `Tonight` and `This weekend` (the two quick filter pills; the board names the filters and gives no string number for the pills)
- `Tonight is 5 pm to 4 am, {city} time.` (the S19 pattern, applied to Tonight)
- `This weekend is {Fri date} to {Sun date}.` and `Tonight is {date}.` (the S20 pattern, applied to the weekend and to Tonight)
- `Any day or time` (zero-match option that drops a lone day or a lone part of day; S29 and S38 cover only the two-part case)
- `Without "{word}"` (zero-match option that drops one typed word)
- `{n} results` / `1 result` as the count on each zero-match option
- `A numbered pin is an area, not an exact address.` (map caption; the feed holds no exact point for a place)
- `Add` (the feed result button; S24 covers the picker)
- `Added` (the picker button for a moment after a stop is saved)
- `From our {city} guide` (heading over the picker's plain-language results)
- `That didn't load.` and `Retry` (reused from the picker's existing error state, for the guide read)
- Category chip labels the parser gives a narrower kind: `Live music`, `Festival`, `Dinner`, `Lunch`, `Breakfast`, `Brunch`, `Coffee`, `Ramen`, `Sushi`, `Drinks`, `Temples`, `Museums`, `Gardens`, `Markets`, `Hikes` (the wide ones reuse the pill names `Eat`, `Do`, `Stay`, `Events`, `Photo spots`)
- Text chips: `kid-friendly`, `pet-friendly` (lower case, as text chips; S16 draws `Kid-friendly` as a chip label)
- Zero-match headline wording when words or a lone part of day are involved: `Nothing ... matching "{word}" ...`, `Nothing ... in the {part of day}.`, `Nothing matches.`

## Interested and "Popular on your plans", part 1: server (feat/planning-board, Dec 11 2026)

APPROVED on the board (board-interested-popular, I1 to I30). Part 1 holds only the strings the shared rules build, in `shared/content-interests.ts`: I1, I2, I3, I14, I15, I16, I18, I19, I20, I27. The rest arrive with the client in part 2. I24 and I25 ("Count me in the totals") are dropped by ruling Q5, and I4 ("{n} saved") is not used in v1 by ruling Q6.

UNAPPROVED, new in this build (API messages a traveler could see only if a request fails):
- `Invalid request`
- `Not found`
- `Something went wrong`
- `Authentication required` (reused from the existing rails)

## Interested and "Popular on your plans", part 2: client (feat/planning-board, Dec 11 2026)

APPROVED on the board and now in the app (`client/src/lib/content-interests.ts`): I1, I2, I3, I6, I7, I8, I9, I10, I11, I12, I13, I14, I15, I16, I18, I19, I20, I21, I22, I23, I27, I28, I29, I30. Not used: I4, I5 and I17 (places, ruling Q6), I24 and I25 (ruling Q5).

UNAPPROVED, new in this build:
- `Turning it off takes effect right away.` (settings footer; I26 said "Turning either off", and one switch remains after ruling Q5)
- `That didn't save. Try again.` under the settings switch when it fails to save (the I29 wording, in a second place)
- The event details line ends with a link whose text is I21, `Who sees what you're interested in`. The board drew the link without wording.
