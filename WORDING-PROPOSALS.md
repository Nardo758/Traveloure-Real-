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
