# Market Content Blueprint

Prose source for spec section 13. This doc describes required/optional fields, source tiers,
per-field provenance, first-party merge and the Kyoto backfill that is described but never applied
by Market Builder.

## 13.1 Source tiers

| Tier (`source_type`) | What | May store | Attribution / licence |
|---|---|---|---|
| `traveloure` | First-party: staff-written, expert- or provider-authored, or AI-drafted and owner-approved | Full content | No third-party credit. Authorship is `authored_by` (user id) plus a visible "by Traveloure" or "by {expert}" / "Curated by {expert}" / "Hosted by {provider}" label. Approval is `approved_by` + `approved_on` (owner user id, server date) when the field is published. |
| `official` | Official site / DMO / government (PUBLISH) | Facts the page states, with a quote | Link to the official page. Default reuse is `link_only` unless the source's terms, recorded on the registry row, say otherwise. |
| `open_data` | OSM, Wikidata, Commons, ODPT (when configured) | Geometry, identifiers, photos, transit facts the licence allows | OSM: "© OpenStreetMap contributors" (ODbL). Wikidata: CC0. Commons: the file's own author + licence, both linked. ODPT: the licence on that feed, once terms are approved. |
| `partner` | Licensed partner feeds (Fever, Ticketmaster, etc.) | Only what the contract allows, usually `internal` or attributed display | Partner credit / "via {Partner}" as the contract says. Not ingested unless a specific feed is later approved. |
| `lookup` | Google Places, Eventbrite, similar | A pointer only: source id, canonical URL, fetched_at, and basic facts already allowed for a user's private plan. Never a description, photo, review, or hours copied onto a public tile or Details view. | `restricted` / `display_in_plan`. The builder's public artifacts must not contain lookup content; a gate fails if they do. |

LOOKUP domains are hard-refused. A pointer may be attached later on a traveler's private plan by the
existing Places path, never by Market Builder.

## 13.2 Field map

"Required" means a public tile cannot publish without it (or an explicit NOT ON SITE / navy-or-no-photo
fallback the blueprint allows). Optional fields are omitted when empty, never invented.

**Place (gem / loose-gem)**
- Required: `placeName`, `city`, `country`, an area or fallback, a hook or the hook fallback
  chain, provenance on every stored field.
- Optional: `address`, `latitude`/`longitude`, `description` / `whyLocalsLoveIt`, `hours`,
  `admission`, `bestFor`, `sourceUrl`, photos, `curatedByExpertId`.
- Who may supply: name, city, hours, admission, official URL: `official` first, then first-party to
  fill a NOT ON SITE gap with evidence, never `lookup`. Coordinates: `official` or `open_data`.
  Description, hook, why-locals: approved `traveloure` preferred. Photos: first-party upload, else
  Unsplash or Commons with credit.

**Event**
- Required: `title`, `city`, `venue` or NOT ON SITE, `startsAt` (date in city zone), area or
  fallback, provenance.
- Optional: `endsAt`, `ticketUrl`, `blurb` / `cardLine`, `billedArtists`, `organizer`, photos,
  `venueLat`/`venueLng`, `venueLocality`.
- Dates and ticket URLs come from `official` (or an approved `partner` feed), not from lookup and
  not from the model. Past events are dropped by the city-local date.

**Area**
- Required: `name`, `slug`, `city`, `country`, centroid (OSM), `radiusKm`.
- Optional: `description` (first-party or official), adjacent keys, lead-expert target.
- Centroid provenance is open_data/OSM. A human-adjusted centroid is `traveloure` with the owner's
  user id and a note, and should still cite the OSM node it started from.

**Recruit ad / area cover**
- Required: area slug, either an approved cover (author + licence, or first-party) or the navy
  fallback. The cover is never a feed item's photo.

**Hook**
- Required to show: text passing the blueprint check, `status=approved`, `approved_by` (user id),
  `approved_on` (server date). Otherwise the tile uses the fallback chain or shows nothing. Source is
  `market_builder` or `staff` / `expert`. Built only from the item's own approved fields.

**Details sections**
- Overview / teaser: first-party preferred; else official quote + link; omit if neither.
- Good to know (Hours, Admission, Good for, When, duration, price, Featured): official facts keep
  their source link; first-party fills only NOT ON SITE gaps; never invent "No description
  available".
- Getting there: area or venue name only for a place (no street, no pin, no map). Transit facts
  from official or ODPT (open_data) with the right credit, never Google Routes content.
- Organizer: official or first-party, attributed.
- Tickets: official or partner ticket URL; the action still shows when missing.

**Photos**
- Required to render: a usable photo as `isPhotoUsable` defines, else the no-photo treatment.
- Third-party: author, author URL, licence, licence URL, source page; Unsplash also stores
  `download_location`. First-party: no credit line; label "by Traveloure" or by the expert/provider.

## 13.3 Per-field provenance

Every stored field on a builder-produced entity has a `content_field_provenance` row. Artifact
payloads carry the same shape while in draft. `checkBlueprint` fails a gate when a stored field has
no current provenance; a third-party field requiring credit is missing author/licence (photos) or a
source URL (official facts); a `lookup` row stores more than a pointer; a required quote is missing
or not a substring of the fetched text; or a published `traveloure` field is missing `authored_by`
or approval fields.

## 13.4 First-party content and merge

`source_type='traveloure'` is first-class. Sub-kinds are `staff`, `expert`, `provider`, `ai_draft`.
An AI draft remains draft until the owner approves; it is still `traveloure` with `authored_by`
pointing at the model stage and `approved_by` the owner. The visible label is "by Traveloure" or
"Curated by {expert}" when attached, never "by Claude".

Merge field by field:
- Judgment / copy (description, teaser, hook, why-locals, tips): approved `traveloure` > official >
  partner. The losing official fact stays in provenance as `superseded`.
- Hard facts (hours, admission, dates, ticket URL, coordinates, official name): official or
  open_data > first-party, except first-party may fill a NOT ON SITE gap or the owner may explicitly
  override in G1 with evidence.
- Photos: an approved first-party photo is not replaced by a scraped one. Additional credited
  third-party photos may appear after the cover.
- Area assignment is deterministic from coordinates or address, not first-party opinion unless the
  owner edits it in G1.

## 13.5 Kyoto backfill (described, not applied)

Today's Kyoto rows stay valid and visible. No migration in this project writes those rows. A later
owner-approved backfill should map usable image credit onto photo provenance, map `source_url` onto
checked official fields, mark hooks from `server/data/tile-hooks.json` as `traveloure` / staff with
their approvals untouched, leave remaining fields `legacy_unknown` rather than invent a source, and
be idempotent with a mapped-vs-grandfathered report. Until then Kyoto conformance skips the
"every field has provenance" rule for `market_build_id IS NULL` and the public feed does not change.
