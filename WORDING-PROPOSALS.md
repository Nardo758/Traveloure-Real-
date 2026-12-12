# Wording proposals

All strings below show their review status. Leon approves wording separately.

## Admin Market Builder

- `invalid`: Check the city, country, time zone and budget. - Approved, Dec 8 wording round.
- `zone_mismatch`: This city already has a different time zone. - Approved, Dec 8 wording round.
- `active_exists`: A run is already active for this city. - Approved, Dec 8 wording round.
- `no_stages_registered`: No builder stages are available. - Approved, Dec 8 wording round.
- `not_allowed`: This action is not allowed for the run's current state. - Approved, Dec 8 wording round.
- Tokyo preset button: Tokyo (Asia/Tokyo). - Approved, Dec 8 wording round.

## FEED-1: expert card

- Expert primary button: "Hire {first name}" ("Hire Aiko"), fallback "Hire this expert". - Approved, Dec 8 wording round.
- Expert card eyebrow: "LOCAL EXPERT". - Approved, Dec 8 wording round.
- Expert line under name: "Plans your trip with you, start to finish." - Approved, Dec 8 wording round.

## EVENTS-ROW-1: event card

- Card action row: Add to plan, Get tickets, Details on one row; "Plan around it" stays inside Details. - Approved, Dec 8 wording round.
- Unsplash credit: "Photo by {name} on Unsplash" (photographer and Unsplash linked). - Approved, Dec 8 wording round.
- Commons credit: "{author}, {licence}", never the bare "Wikimedia Commons". - Approved, Dec 8 wording round.
- No-photo header uses the feed theme icon map, calendar icon when no theme. - Approved, Dec 8 wording round.
- Hero weekend line: "Two days in Kyoto, walked with a local expert" (replaces "...with a local"). - Approved, Dec 8 wording round.

## CARD-PHOTOS-1: Fever photo credit

- Fever event photo line: "Image: Fever". - Approved (Dec 9).

## DETAILS-VIEWS-1: the seven Details views (board 5)

Source: `card-photos-board.html`, board 5, in the Dec 9 design pack. All of the below are **approved, Dec 9**, and are
implemented in the Details layer (`client/src/lib/details-sections.ts` and the components beside it).

Words already used elsewhere in the product — Overview, Good to know, Booking, Meeting point, Provider, Tickets,
Organizer, Offerings, Check-in, Check-out — are reused exactly as they already read, never re-coined. They are listed
once here because they are new to the **Details views**: none of them existed in `DetailsView` before this lane.

Skipped, because already in code: the S1-S5 gallery and credit strings ("Photo: {author} / {source} · {licence} ·
checked {date}", "Image: {partner}", "{item name}, photo {n} of {m}", "Previous photo", "Next photo", "Show photo {n}"),
"{n} of {m}", "+{n}", "Official site", "Add to plan", "Save", "Share", "Book", "Get tickets", "More in Kyoto",
"curated by {name}", "Hire {first name}", "By quote", "local expert", "plan package".

Section heads
- N1 "Overview"
- N2 "Good to know"
- N3 "Location and getting there"
- N4 "Organizer"
- N5 "Provider"
- N6 "Tickets"
- N7 "Booking"
- N8 "What's included"
- N9 "Meeting point"
- N10 "Day outline"
- N11 "Offerings"
- N12 "Why we suggest it"

Row labels
- N13 "Venue"
- N14 "Area"
- N15 "Hours"
- N16 "Admission"
- N17 "Good for"
- N18 "Price"
- N19 "Check-in"
- N20 "Check-out"

Kind labels
- N21 "Place"
- N22 "Service"
- N23 "Stay"
- N24 "Recommended"
- N25 "Ready-made"
- "Activity" (the hotel-or-activity view's label for an activity, alongside "Stay" for a hotel) - **Approved by the
  owner, Dec 10.** Board 5 D is titled "Hotel or activity" while N21-N25 named only "Stay"; this closes that gap. It is
  a kind label, not a new row or section.

Lines
- N26 "Source: {source}, checked {month year}"
- N27 "No ticket is listed for this event."
- N28 "No booking is needed to visit."
- N29 "The exact address is sent after you book."
- N30 "The provider confirms a price before you pay."
- N31 "Offered by {partner}"
- N32 "Price from {partner}"
- N33 "Price and availability are shown by {partner} when you book."
- N34 "Built by {name}, local expert"
- N35 "More" (the overflow menu's name; the control itself shows "···")

Logistics addendum (same board, approved Dec 9)
- N36 "Transport" (row label; first row of Good to know, or of What's included on a service)
- N37 "Included. {detail}" (`{detail}` is the provider's own words, for example "Pickup from your hotel.")
- N38 "Not included. Make your own way to the meeting point."
- N39 "Not included. Make your own way to the venue."
- N40 "Not stated. Ask the provider."
- N41 "Not stated. Check the official site." (events)
- N42 "Included. Transport between stops is included." (ready-made)
- N43 "Not included. Transport between stops is not included."
- N44 "Nearest station" (row label)
- N45 "{station}, {n} min walk"
- N46 "From your last stop" (row label; only when the item is in the plan and has a stop before it)
- N47 "{n} min from {stop}"
- N48 "Day 1 starts near" (row label, ready-made only)

Plan board day view (`board-plan-legs`), approved in the same Dec 9 ruling and **not built by this lane** (the legs belong
to the plan board, not to Details):
- N49 "Pickup included"
- N50 "Make your own way"
- N51 "Ask the provider"
- N52 "Too tight. Travel from {stop} takes {n} min."

**Ruled Dec 10:** the open item above is closed — "Activity" is approved by the owner as the activity's kind label,
beside "Stay". Nothing else in this file is waiting on a ruling.

## S8 / S9 singulars (approved Dec 9)

The gallery and review strings (S1-S41) are approved; these two singulars were approved with them and are recorded here
because they are the forms a screen shows at one:

- S8 singular: "1 photo to review"
- S9 singular: "1 item with no licensed photo"

## DETAILS-MAP-1: the location map block (APPROVED Dec 10)

One string is new with the Details map block; the block is a picture, so its accessible name is what a screen reader
reads.

- "Map" (the aria-label on the map block). - **Approved Dec 10.**
- Nothing else: the pins carry no words, and the ODbL line ("OpenStreetMap contributors") is the required attribution the
  map already draws, not a new string.

## DETAILS-CAPTURES-1: the fixture credit (UNAPPROVED)

Capture fixtures carry a credit that says what they are, once, with no publisher after it.

- "Photo: Traveloure test fixture, not a licensed photo" (the `display` credit on a fixture photo row). **UNAPPROVED.**
- It replaces the two-part "author / licence" form for fixtures only; a real Commons or Unsplash photo keeps its existing
  approved line.

## DETAILS-G-1: the away line (APPROVED Dec 10)

The away string changes, on the three places that draw it: the expert profile's grey line under the chips, the provider
storefront's pill, and the service page's pill.

- Was: "Away — back {date}" ("Away — back Dec 19").
- Now: "Away until {date}" ("Away until Dec 19"). - **Approved Dec 10** (Leon, relayed in the Details builder session).
- The date format is unchanged (short month and day), and so are the test ids.
- No other string is new: the expert's own away message and "This expert isn't taking requests yet." are the existing
  ones, moved into the same grey line.

## READY-MADE-COMPLETE-1: stop details on a bought plan (UNAPPROVED)

A plan bought as a ready-made shows each stop's stored details on the stop's sheet. Four labels are new; a row whose
value is not stored is not drawn.

- "About this stop" (the stop's stored description). **UNAPPROVED.**
- "Time here" (the stop's stored length, as "45 min", "1 hr" or "1 hr 30 min"). **UNAPPROVED.**
- "Pickup point" (the stop's stored pickup point). **UNAPPROVED.**
- "Drop-off point" (the stop's stored drop-off point). **UNAPPROVED.**
- "{n} min", "{n} hr", "{n} hr {m} min" (the stop length formats). **UNAPPROVED.**
- "Photo: {author}, {licence}, via {source}" (the hero photo credit on the ready-made page and the bought plan, built
  from the stored credit fields; a part that is not stored is left out). **UNAPPROVED.**
- Reused, not new: "Good to know", "Transport", "Included. Transport between stops is included.", "Not included.
  Transport between stops is not included.", "Not stated. Ask the provider." and "Built by {name}, local expert".
- The day outline on the ready-made page is the server's existing derived day headline ("{first stop} & more"), an
  existing string, shown under the existing "Day {n}" label.

## READY-MADE-COMPLETE-2: Optimize refusal, confirmed facts, leg drawer, transport (UNAPPROVED)

Four strings from the ready-made builder board (numbers are the board's).

- R59 "Optimize isn't available on a ready-made plan. It comes complete." (what every Optimize endpoint answers for a
  bought ready-made; the buttons are hidden, so a traveler normally never sees it). **UNAPPROVED.**
- R44 "Confirmed by your expert, {date}" (under a stop fact the ready-made's expert confirmed, on the buyer's stop
  sheet; the date is short, as in "20 Nov"). **UNAPPROVED.**
- R45 "The map shows both ends. No route line is drawn." (under the expert's leg drawer map). **UNAPPROVED.**
- R72 "Say whether transport between stops is included." (the author's readiness list while transport is not answered;
  "Not stated" does not count as an answer). **UNAPPROVED.**
- Removed with the leg drawer's route line: "{mode} route", "Route: Google Maps" and "stop order, not a route".

## READY-MADE-AUTHOR-1: listing panel inputs (UNAPPROVED)

The expert's ready-made listing panel gains transport, Good to know and a cover picker. Numbers are the board's.

- R2 "Choose a cover photo". **UNAPPROVED.**
- R3 "Transport between stops" (also the label on the buyer's side, an existing string there). **UNAPPROVED.**
- R4 "Buyers see this word on the listing and on their plan." **UNAPPROVED.**
- R5 "How travelers are picked up". **UNAPPROVED.**
- R6 "Hotel", R7 "Station", R8 "Meeting point", R9 "Shuttle". **UNAPPROVED.**
- R10 "Pickup place (optional)". **UNAPPROVED.**
- R11 "Note for travelers (optional)". **UNAPPROVED.**
- R12 "Shown only when it adds to the word above." **UNAPPROVED.**
- R13 "Add a tip", R14 "Move up", R15 "Move down", R16 "Remove tip". **UNAPPROVED.**
- R17 "{n} of 6 tips". **UNAPPROVED.**
- R18 "Photo link", R20 "Photographer", R21 "License", R23 "Source". **UNAPPROVED.**
- R22 "Add the photographer." / "Add the license." / "Add the source." (under an empty credit field). **UNAPPROVED.**
- R24 "A cover needs a photographer, a license and a source." (Leon's wording, with "licence" respelled; also the
  server's refusal). **UNAPPROVED.**
- Spelling: the board and Leon wrote "licence". The US spelling check (ledger `2026-10-08-us-spelling-guard`) fails
  on it in client copy, so R21, R22 and R24 use "license" here. Leon to confirm.
- R25 "Use this photo". **UNAPPROVED.**
- R55 "One line each, up to 6, 140 characters each." **UNAPPROVED.**
- R57 "Transport and Good to know changes also go to review." (on an approved listing). **UNAPPROVED.**
- R72 "Say whether transport between stops is included." now also stops a submit and an approval. **UNAPPROVED.**
- Not on the board, new here: "Good to know takes up to 6 tips. You have {n}." and "Tip {n} is {m} characters. Keep each
  tip to 140." (the server's refusals; the panel blocks both before a save). **UNAPPROVED.**
- Not on the board, new here: "{n}/140" (the count under each tip). **UNAPPROVED.**
- Reused, not new: "Included", "Not included", "Not stated", "Good to know", "Cover photo", "Remove", "Cancel" and
  "Photo: {author}, {licence}, via {source}".
- Not used: R1 "No cover yet. You need one to publish." A cover is still optional at submit, so the sentence would be
  untrue today. R19 "From Wikimedia Commons, Unsplash or Pexels." The server accepts the expert's own upload, an
  official source and Wikimedia Commons, and refuses Unsplash and Pexels, so the hint would be wrong.

## READY-MADE-AUTHOR-2: stop form, day list, meal on your own, cover block (UNAPPROVED)

The expert's workspace: one stop form for adding and editing, day controls, and a cover needed to publish.

- R1 "No cover yet. You need one to publish." (Leon's wording; now true, so it is shown). **UNAPPROVED.**
- R26 "Description". **UNAPPROVED.**
- R27 "What the traveler does here, in a sentence or two." **UNAPPROVED.**
- R28 "Starts", R29 "Ends". **UNAPPROVED.**
- R30 "Change any one and the other two follow." **UNAPPROVED.**
- R31 "Save stop" (the button on both adding and editing; it replaces "Add to Day {n}", "Save location" and
  "Save note"). **UNAPPROVED.**
- R53 "Add a day", R54 "Remove this day". **UNAPPROVED.**
- R76 "Add a cover photo with its credit." (the line that stops a submit and an approval). **UNAPPROVED.**
- R82 "Meal on your own" (a choice in the stop's Type list). **UNAPPROVED.**
- Not on the board, new here:
  - "No map location. It names a meal travelers arrange themselves." (under Type when Meal on your own is chosen)
  - "A stop has to end after it starts, on the same day."
  - "Time here is a length, like 45 min or 1 hr 30 min."
  - "Use a 24-hour time, like 09:00." (server refusal)
  - "Starts, Time here and Ends don't agree. Change one and the other two follow." (server refusal)
  - "Keep the description to 600 characters." and "Keep each pickup and drop-off point to 200 characters."
    (server refusals)
  - "Day {n} still has stops. Move or remove them before you remove the day." (server refusal)
  - "Stop saved" and "Couldn't change the days" (toasts)
  - "No leg here. A meal on your own has no map location." (between a meal on your own and the next stop, in the
    expert's day list and leg review)
  - "1 hr 30 min" (the example inside Time here) and "Optional" (inside Pickup point and Drop-off point)
  All **UNAPPROVED.**
- Reused, not new: "Time here", "Pickup point", "Drop-off point" (still UNAPPROVED from READY-MADE-COMPLETE-1),
  "Title", "Type", "Location", "Expert note", "Cancel", "Est. Cost (USD)".

## READY-MADE-AUTHOR-3: readiness meter, quality score, pets welcome, preview as buyer (UNAPPROVED)

The expert's listing panel: the build standard with its score, a yes or no on pets, and a read-only buyer preview.

- R32 "Ready to publish", R33 "Fix before you submit", R37 "Worth checking". **UNAPPROVED.**
- R34 "{stop} is not on the map." with the link "Set its location". **UNAPPROVED.**
- R35 "{stop} starts at {time}, after it closes at {time}." with the link "Change the time". **UNAPPROVED.**
- R36 "You can't get from {stop} to {stop} in time. The leg takes {n} min and there are {n} min between them."
  with the link "Open the leg". **UNAPPROVED.**
- R38 "{stop} has no opening hours checked. You can still submit." **UNAPPROVED.**
- R39 "Everything checks out. You can submit." **UNAPPROVED.**
- R40 "The same check runs when our team approves the listing." **UNAPPROVED.**
- R41 "Preview as buyer", R43 "This is what a buyer gets after purchase. Nothing here can be changed.",
  R46 "Back to the build". **UNAPPROVED.**
- R58 "{stop} starts at {time}, after it closes on {days}. Buyers traveling on those days will miss it."
  **UNAPPROVED.**
- R60 "Build standard", R61 "Met", R62 "Missing", R63 "Check". **UNAPPROVED.**
- R64 "Day {n} has no start point. Put its first stop on the map.", R65 "Day {n} has no end point. Put its last stop
  on the map." **UNAPPROVED.**
- R66 "Day {n} has {n} timed stops. Keep it to 5 so there is room between them." **UNAPPROVED.**
- R67 "Day {n} has less than 15 min between {stop} and {stop} after travel." **UNAPPROVED.**
- R68 "Day {n} has no {meal}. Add a meal stop or mark it as on your own." **UNAPPROVED.**
- R69 "{stop} has no description.", R70 "{stop} has no length.", R71 "{stop} needs a fixed time. It takes timed
  entry." **UNAPPROVED.**
- R72 "Say whether transport between stops is included." **UNAPPROVED.**
- R73 "Night {n} has no place to stay. Add a stay or name the area." **UNAPPROVED.**
- R74 "Add at least 3 tips. You have {n}.", R75 "Add a season or weather note." **UNAPPROVED.**
- R77 "The price is well above similar {n}-day plans in {city}. Check it." (and "well below"). **UNAPPROVED.**
- R78 "Quality score", R79 "{n} of 100", R80 "You need {n} to submit." **UNAPPROVED.**
- R81 "Ten items, 10 points each. A "Check" counts 5. Items that must be met are not scored." **UNAPPROVED.**
- Section labels on the meter: "Must be met to submit", "Counted in the quality score", "Stop location",
  "Licensed cover", "Transport answered", "Start and end point per day", "Stops per day, with room between",
  "Meals", "Description", "Length", "Fixed time where needed", "Where to stay", "Tips", "Season or weather note",
  "Price sense". **UNAPPROVED.**
- Link words on the meter: "Choose a cover photo", "Go to transport", "Open day {n}", "Open the stop",
  "Go to Good to know", "Go to best season", "Go to price". **UNAPPROVED.**
- Not on the board, new here:
  - What a met item says: "Every stop is on the map.", "The cover has its credit.", "Transport between stops is
    answered.", "Each day starts and ends at a stop on the map.", "Each day has room between its stops.",
    "Every day names its meals.", "Every stop has a description.", "Every stop has a length.", "Every timed entry
    has a fixed time.", "Every night has a place to stay.", "Good to know has at least 3 tips.", "Best season is
    set.", "The price is in line with similar plans.", "Too few similar plans to compare with yet."
  - "Quality score {n} of 100. You need {n} to submit." (the line that stops a submit and an approval)
  - Pets on the listing panel: "Are pets welcome on this plan?", "Yes", "No", "This is your own statement to buyers.
    Service animals are not pets, so they are not part of this answer."
  - Pets on the store page and the bought plan: the row "Pets" with "Pets welcome" or "No pets", and under it
    "Stated by the expert who built this plan. Service animals are not pets."
  - Preview: "Ready-made" (the small label over the title), "Loading the preview…", "The preview could not be
    loaded. Close it and try again.", "No stops yet. Add stops to the build to see them here."
  All **UNAPPROVED.**
- Changed on the old checklist: "Before you can submit" is now R33, "Worth a look" is now R37, and "Nothing blocks
  submitting" is now R39.

## READY-MADE-AUTHOR-4 (admin review, minimum score, edits to a live listing) - all UNAPPROVED

Board strings used as written: R47, R48, R50, R56, R57, "Reviewer notes", "Only our team sees these.", "Message to the expert (sent with a return)", "Send back", "Checklist (same lines the author sees)".

New strings, UNAPPROVED:

| Where | String |
|---|---|
| Author banner, edit returned | We asked for changes to your edit. The approved version is still on sale. |
| Author banner, message heading | Message from our team |
| Author banner and admin flag | What this edit changes |
| Change names | Title / Days / Type of plan / Best season / Price / Cover photo / Transport between stops / Good to know / Pets / Stops and legs |
| Author status note, approved (replaces "Live for travelers. Changing the title, length, price or photo sends it back for re-review.") | Live for travelers. |
| Author toast after a held save (replaces "Saved - back in review") | Saved. Edit in review |
| Author save refused, listing changed meanwhile | This listing changed while you were editing. Reload and try again. |
| Admin flag on an edit | Edit to a live listing |
| Admin flag line | The approved version stays on sale while this edit is reviewed. |
| Admin button on an edit | Approve edit |
| Admin checklist, nothing blocking | Nothing blocks approval. |
| Admin checklist, blocked | Not ready: {n} to fix. Approve is off until the author fixes them. |
| Admin, send back with no message | Write a message to the expert before you send this back. |
| Admin, notes button and toasts | Save notes / Notes saved / Notes not saved |
| Admin toasts | Edit approved / Sent back to the expert / Not sent |
| Admin, review load failed | The review could not be loaded. |
| Admin, edit changed during review | This edit changed while you were reviewing it. Reload and review it again. |
| Admin, no edit waiting | No edit is awaiting review |
| Minimum score label | Minimum quality score to submit |
| Minimum score hint | A whole number from 0 to 100. It applies to every ready-made. |
| Minimum score button and toast | Save minimum / Minimum saved |
| Minimum score refusal | The minimum is a whole number from 0 to 100. |

## READY-MADE-AUTHOR-5 (review levels, monthly check, 14-day warning, paused listing) - all UNAPPROVED

Board strings used as written: R86, R87, R88, R89, R90, R91, R92, R93 (progress line), R98, R99, R100, R102, R103.

Board strings adapted, UNAPPROVED:

| Where | String | Note |
|---|---|---|
| Warning banner (R95 form) | Monthly check: {the check's own line} Fix it by {date} or the listing is paused. | The check's stored-hours line replaces "{stop} now closes at {time}" |
| Paused, one stop (R100 form) | Paused on {date} because 1 stop needs fixing. | Singular form of R100 |

Board strings not shown yet: R94 (buyer raised a problem), R96 (closed for good), R97 (last and next check dates), R101 (change the time link).

New strings, UNAPPROVED:

| Where | String |
|---|---|
| Review level, after a reset | After going back to full review you also need one new approval from our team. |
| Admin, edit on sale under light review | On sale under light review. Check it now. |
| Admin, after-check button and toast | Mark checked / Marked checked |
| Paused by a reviewer | Our team paused this listing. |
| Ask sent, full review | We have your request. Our team checks it before it goes back on sale. |
| Ask passed, light review | The listing is back on sale. |
| Ask refused | Not ready yet. Fix what is listed, then ask again. |
| Warning, fix waiting on us | Your fix is with our team. The listing is not paused while we check it. |
| Warning, no line to show | Monthly check: A stop needs fixing. Fix it by {date} or the listing is paused. |
| Store page, listing not on sale | If you already bought it, your plan is in My plans and has not changed. |
| Admin pause buttons and toasts | Pause listing / Put back on sale / Listing paused / Back on sale |
| Save toast, light review | Saved. On sale now |
| Server refusals | This listing is not paused / This listing is not on sale / This listing was not paused by a reviewer / No edit is awaiting an after-check / This listing changed. Reload and try again. |

New stored value (not a visible string): `edit_review_status = 'after_check'`, an edit on sale under light review that our team has not checked yet. No migration; the column has no CHECK.

## EXPERT-LOCAL-EVENTS-1 (local events from local experts, server rules; migration 485)

Board strings E1 to E128 are approved (Leon, Dec 11 2026), except E127 ("Checked by a reviewer on {date}"), which is dropped. The flyer strings (E40, E46, E91, E92) are not used in v1: link and note only.

New strings, UNAPPROVED:

| Where | String |
|---|---|
| Form, city not allowed | You can post only in the cities you are approved for. |
| Form, weekly cap | You can send 10 events in a week. Try again in a few days. |
| Form, start too far ahead | An event can start up to 6 months from today. |
| Form, paid with no amount | Add the price per person. |
| Form, bad verification link | That link does not look right. Use a full web address. |
| Form, bad photo link | That photo link does not look right. Use a full web address. |
| Edit or withdraw after the end | This event is over and can no longer be changed. |
| Post, not an approved expert | Posting events is open to approved local experts. |
| Admin check, end before start | Date. The end is before the start. |
| Admin check, no cover | Cover. No photo was added. |
| Admin check, cover host | Cover. We cannot show photos from this site, so the event goes live without its photo. |
| Admin check, note only | Link. None sent; the expert left a note. |
| Server refusals | Event not found / This event changed. Reload and try again. / This event is already withdrawn / This event is not awaiting review / This event is not on the feed / Check the form and try again. / Notes are text, up to 4,000 characters. |
| Credit fallback in the admin queue | A local expert |

## EXPERT-LOCAL-EVENTS-2 (client screens, UNAPPROVED)

| Where | String |
|---|---|
| Expert and admin side menu | Local events |
| Form, photo hint (E30 without Pexels, as ruled) | From Wikimedia Commons or Unsplash, or a photo you took. |
| List, status line with no date stored | Our team is checking it. / Travelers can see it. |
| List, read failed | Failed to load your events |
| Admin panel, price row label (same word as E18) | Price |
| Admin panel, notes button and results | Save notes / Notes saved / Notes not saved |
| Admin panel, read failed | Failed to load the event |
| Details, address row label (same word as E9) | Address |

## VENUE-WHATS-ON-1 (server refusals for the admin venue routes, UNAPPROVED)

V1 to V26 on board-venue-whats-on are approved; V24 is "Venues with upcoming events" by ruling Q7. The strings below
are new, are shown only to our team by the admin venue routes, and are not approved.

| Where | String |
|---|---|
| Create, city we do not run | Venue pages are open only in the cities we run. |
| Create or rename, vague name | That name is an area or a placeholder, not one venue. |
| Create, name gives no page address | That name gives no page address. Enter one using letters, digits and hyphens. |
| Create or edit, page address in use | Another venue in this city already uses that page address. |
| Edit, live venue | A live venue's page address cannot change. |
| Create or edit, point outside the city | That point is outside the city. Venue pages are for venues inside it. |
| Create or edit, half a point | A point needs both a latitude and a longitude. |
| Create or edit, area in another city | That neighborhood is not in this city. |
| Link, event not found | We could not find that event. |
| Link, event in another city | That event is in another city. |
| Link, event outside the city | That event is held outside the city, so it has no venue page. |
| Read failures | Failed to load venues / Failed to load the venue / Failed to create the venue / Failed to save the venue / Failed to link the event / Failed to unlink the event |

## VENUE-WHATS-ON-2 (public venue page, UNAPPROVED)

The page uses V1 to V26 as approved, with V24 as "Venues with upcoming events". Two strings are not on the board.

| Where | String |
|---|---|
| Venue page, while it reads | Loading the venue |
| Venue page, read failed | This venue could not be read right now. Try again in a moment. |

## WEEKEND-DIGEST-1 (weekend digest, part 1, UNAPPROVED)

The email and its rules use D1 to D51 as approved on board-weekend-digest. Five strings are not on the board.

| Where | String |
|---|---|
| Email subject with one event | This weekend in {City}: 1 event |
| Email preview line with one event | {event title}. |
| Plan block, one day left | day to go |
| Photo credit under an event photo | Photo: {author}, {license} |
| Setting refused, city missing or not one we run | Pick a city from the list. |

## WEEKEND-DIGEST-2 (weekend digest screens, part 2, UNAPPROVED)

The settings card, the feed prompt and the unsubscribe page use the board's strings as approved. Four strings are not on the board.

| Where | String |
|---|---|
| Settings card and feed prompt, save failed | That did not save. Try again. |
| Unsubscribe page, while it reads | Checking your link |
| Unsubscribe page, read or stop failed | That did not go through. Try again. |
| Unsubscribe page, retry button | Try again |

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
