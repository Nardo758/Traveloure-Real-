# Bento tile blueprint

Path in repo: docs/design/bento-tile-blueprint.md
Version 1, 2026-12-05. Owner: Leon. Applies to the city feed page only.

This is the one place that says how a bento tile is built. Every future pass
must follow it. If code and this file disagree, stop and report; do not quietly
change either one.

Each rule carries a status:
- RULED: Leon has decided it. Build to it.
- PROPOSED: written by Claude to close a gap. Do NOT build it until Leon marks
  it RULED.

## 0. Standing locks

- RULED. The landing hero, the landing event cards and the destination anchors
  do not change look or content without Leon's explicit say.
- RULED. The bento is a layout over a list the feed already built. It never
  adds, removes or reorders items. Order and membership belong to the feed.
- RULED. No wording is added or changed without Leon. Every label on a tile or
  in Details is listed in section 9.
- RULED. Photo standard: bright daylight, people in frame, one clear subject,
  credited. Leon picks photos; agents never swap one.
- RULED. A closed (waitlist) market shows only the waitlist state: no tiles, no
  Details, no events.

## 1. Containers

Grid: 4 equal columns from 1024px up, 14px gap, rows at least 272px tall and
growing when content needs more. Below 1024px: one column, anchor first.

| Code | Size | Used for |
|---|---|---|
| A | 2 columns by 2 rows | the area's lead: expert anchor or recruit anchor |
| S | 1 by 1 | the default tile |
| W | 2 by 1 | wide tile beside the anchor |
| F | 4 by 1 | closing feature tile |
| P | 1 by 1 | concierge panel, only when the feed emits one |

Placement comes from layoutBento in client/src/lib/bento-spans.ts and nowhere
else. Small areas (RULED):
- anchor only: A is 4 columns by 1 row
- anchor + 1: A 2x2, one W stretched to 2 rows beside it
- anchor + 2: A 2x2, two W stacked beside it
- No cell is ever left empty.

Every tile: white card, 1px border var(--earn-border), 14px radius, soft
resting shadow, deeper shadow on hover, photo zooms slightly on hover (off when
the visitor prefers reduced motion).

## 2. Tile types and where each may appear

| Feed kind | Tile type | Containers |
|---|---|---|
| lead-expert, expert (as lead) | expert anchor | A |
| none (area has no lead) | recruit anchor | A |
| gem, loose-gem | place tile | S, W, F |
| event | event tile | S, W, F |
| vendor-service | service tile | S, W, F |
| package | ready-made tile | W, F (S only when no wide slot is left) |
| expert (not the lead) | expert tile | S, W |
| recommendation / offering type | offering tile | S, W, F, and only when it has a real product (section 7) |
| panel | concierge panel | P |

## 3. Front anatomy: S, W and F tiles

Top to bottom. Nothing else goes on the front.

1. Photo area
   - With a usable photo: S has the photo across the top, 132px tall from
     1024px up and 168px below. W has it on the left 42%. F has it on the left
     60%. Below 1024px W and F stack like S.
   - RULED (Leon, 2026-12-05). A photo Traveloure sourced from a third party
     (Unsplash, Wikimedia Commons, any other outside source) renders only when
     its stored credit has an author AND a licence (isPhotoUsable in
     client/src/lib/details.ts). Otherwise the tile uses the no-photo
     treatment. A photo the listing's own expert or provider uploaded is
     exempt: it needs no credit line. A banned photo is treated as no photo.
     If isPhotoUsable does not tell the two apart today, report it in the BP
     reconcile; do not change it.
   - No photo: no color band and no gradient. The whole tile is #F4F1E9, the
     title is in the serif, and the body starts at the top.
   - Marks that sit on the photo: the reference-photo chip when the photo is a
     reference photo; the Featured badge on a featured service.
2. Badge (RULED)
   - One at most. Shown only when it says something: Eat, Stay, Photo spot,
     EVENT, READY-MADE. The generic "Do" / "DO" badge is never drawn.
   - With a photo it sits top-left on the photo, 10px in. Without a photo it is
     the first line of the body.
3. Title
   - With a photo: sans, semibold, 15px on S and 17px on W, up to 2 lines.
   - No photo, and every F tile: serif, semibold, 18px on S and 24px on W / F,
     up to 2 lines.
   - A title is never cut mid-line. Clicking it opens Details.
4. Hook (RULED)
   - First match wins: (a) the approved authored hook from tile_hooks, read as
     data.hook; (b) the fallback chain in bentoHook; (c) nothing, and the tile
     closes the gap.
   - Fallback chain by type: place: "Good for {bestFor[0]}", else the first
     sentence of whyLocalsLoveIt or description. Event: first sentence of the
     description. Service and offering: tagline or short description, else
     first sentence of the description. Ready-made: subtitle or summary, else
     first sentence of the description. Expert: headline, else first sentence
     of the bio.
   - 2 lines at most with a photo, 3 lines without. Whole lines only.
   - A draft hook is never shown. A hook never carries a link, an @handle, a
     clock time or a price (tileHookProblem in shared/tile-hook.ts).
5. Meta line (RULED): exactly one, in the monospace, never uppercased, omitted
   when its data is missing.
   - place: "curated by {first name}"
   - event: date, then venue; with no venue, the price ("Free", the price
     range, or "From ${min}")
   - event date uses the event city's own timezone: ongoing "Now until Dec 13",
     "Last day today"; future single "Thu, Dec 31"; future multi "Dec 20 - Jan 5"
     (RULED, Leon, 2026-12-05).
   - service: duration, then the linked source (@handle, plain name, or
     "via {Partner}")
   - ready-made: "{n} days"
   - expert: rating and review count, only when there is at least one review
   - Hours, admission, the checked date and the source link stay in Details.
6. Price chip
   - Shown when the item has a price. "$" plus a whole number; a service priced
     under 1 reads "Custom quote" (servicePriceDisplay).
   - With a photo: bottom-right on the photo. Without: top-right of the tile.
7. Action row (section 4).
8. Disclosure
   - An event whose Get tickets link earns commission carries the
     partner-commission note directly under the action row.

## 4. Buttons (RULED)

Every S, W and F tile has exactly three actions, always in this order, on one
row:

| # | Button | Look | Opens |
|---|---|---|---|
| 1 | Add to plan | filled navy, white text | the add-to-plan flow |
| 2 | Book (events: Get tickets) | filled teal when the item has its own booking or ticket link; otherwise a navy outline: white on photo tiles, see-through on no-photo tiles (RULED, Leon, 2026-12-05) | its own link when it has one; otherwise the Booking Concierge for that item |
| 3 | Details | light grey outline, teal text | the Details view (section 8) |

- No button is ever hidden for lack of data. A tile with no booking link still
  shows Book, outlined, and it opens the concierge. That is the single pattern
  for every no-data tile.
- There is never a fourth button. Ask an expert, Save, Share and the official
  site live in Details.
- Size: 44px tall below 1024px. From 1024px up, 32px tall. Labels are never
  clipped and the row never wraps. Each button is as wide as its label needs
  and the spare width is shared; the buttons are NOT forced to equal thirds.
- W and F tiles use the same row, capped at 264px wide from 1024px up.

## 5. Anchors (A)

Expert anchor (RULED)
- Full-bleed photo: the expert's portrait, else a photo borrowed from one tile
  in the area (that tile then uses the no-photo treatment, so a photo appears
  once per page).
- Dark gradient over the bottom 62% only. The top of the photo stays clear.
- Text, bottom-left: eyebrow "NEIGHBORHOOD LEAD", middle dot, "LOCAL EXPERT";
  headline "{area}, the way {first name} walks it"; bio, 2 lines.
- Buttons: "Plan with {first name}" (coral fill var(--coral-fill); with
  ", from ${price}" appended when the expert has a lowest price) and
  "View profile" (white outline).
- A borrowed photo carries its credit as the last line of the anchor, linked.

Recruit anchor (RULED)
- Same frame. Eyebrow "NEIGHBORHOOD LEAD", headline
  "Become {area}'s lead expert", one coral "Apply" button to the expert
  sign-up. Wording is pending Leon's copy pass; do not change it.
- Any photo it shows carries its credit, linked.
- The recruit anchor never takes a feed item; every place keeps its own tile (RULED, Leon, 2026-12-05).
- Recruit ads use their own area cover and never borrow a place's photo (RULED, Leon, 2026-12-05).

Anchors have no hook, no badge and no three-button row.

## 6. Concierge panel (P)

RULED. Rendered only when the feed emits one. Wash background, coral eyebrow
"CONCIERGE", serif title, one line of text, one coral button. It is the only
second coral on an area.

## 7. What keeps a tile off the page

A tile that fails one of these is not rendered at all. The filter lives in the
feed (server), never in the tile component.

| Rule | Status |
|---|---|
| The market is closed (waitlist): nothing renders | RULED |
| The listing's owner is a test account (users.is_test, or the QA email domain), per the one predicate in server/services/test-account.ts | RULED |
| An offering / recommendation category with no real product behind it | RULED |
| An event whose last day is before today in the event city's own timezone (Asia/Tokyo for Kyoto) (RULED, Leon, 2026-12-05) | RULED |
| A service with no description is NOT dropped (Leon, 2026-12-05): it uses the hook fallback and the no-photo look | RULED |
| An item with no title is NOT dropped: it shows its own label | RULED |

A missing photo, hook, meta line, price or booking link never hides a tile;
each has its fallback above.

## 8. Details view

RULED. Details is the shared DetailsView family in
client/src/components/details/. No second layout.

Which view opens:
- place: GemDetails. event: EventDetails. service: ServiceDetails.
- ready-made: its own full page. expert: the expert's profile.

Order, top to bottom. A part with no data is omitted, never filled:
1. Gallery: every photo held for the item that passes isPhotoUsable, cover
   first, 8 at most. The credit sits under each photo.
2. Header: type label, area, city; then the title.
3. By-line: "Curated by" (place), organizer (event), "Hosted by" (service).
4. Overview: the description. For a place this is the teaser only.
5. Good to know: fact rows. Place: Hours, Admission, Good for, and the checked
   wording from composeGemFactLine. Event: When, and the commission note.
   Service: duration, price, Featured.
6. Location / getting there: area or venue name. For a place: NO street
   address, NO coordinates, NO map link (thin-gem ruling, shared/gem-teaser.ts).
7. Organizer (events).
8. Actions, pinned at the bottom, in DetailsView's own order: Add to plan,
   Ask an expert, Book / Get tickets, Save, Share, Official site.

- RULED. Ask an expert shows only while the city has an eligible expert.
- Book and Share are always visible, never in the overflow menu (RULED, Leon, 2026-12-05).
- Ask an expert uses the same navy outline as Book (RULED, Leon, 2026-12-05).
- RULED (Leon, 2026-12-05, built in pass 5 item 7a). A credit is a link: the author or source name links to the file's
  source page and the licence name links to the licence, whenever those URLs
  are stored.

## 9. Wording in use

Tile: Add to plan, Book, Get tickets, Details, Custom quote, Featured,
Good for, curated by, via, Free, From, days.
Badges: Eat, Stay, Photo spot, EVENT, READY-MADE.
Anchor: NEIGHBORHOOD LEAD, LOCAL EXPERT, "{area}, the way {name} walks it",
"Become {area}'s lead expert", Plan with, from, View profile, Apply.
Panel: CONCIERGE, Optimize (RULED, Leon, 2026-12-05).
Section header: "{AREA}" and the count, "See all in {area}".
Details: Curated by, Hosted by, When, Hours, Admission, Good for.
Anything not on this list needs Leon before it ships.

## 10. Tokens

- Navy var(--earn-navy). Teal var(--earn-teal), teal text var(--earn-teal-ink).
- Coral button fill var(--coral-fill). Coral text var(--coral-text).
  var(--earn-coral-ink) is never used under components/bento.
- Border var(--earn-border). Muted text var(--earn-muted). No-photo ground
  #F4F1E9. Details-button outline #DAD6CC.
- Serif = TITLE_FONT. Monospace = MONO. Everything else is the body sans.
- In TSX the middle dot and the right arrow are written as the escapes
  {"\u00B7"} and {"\u2192"}, never as literal characters.

## 11. How this file is enforced

- A unit test (client/src/components/bento/__tests__/bento-blueprint.test.tsx)
  renders one fixture per tile type and fails when a tile breaks sections 3-5.
- A page audit in the click-through script checks the same rules on the live
  page at four widths.
- A pass that needs to break a rule changes this file first, in the same
  commit, with Leon's say recorded in the commit message.
