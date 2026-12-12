/**
 * Batches 10, 11 and 12: the provider console's blockers, the deposit that collected nothing, and
 * the expert catalog's paused ready-mades.
 *
 * Run with: npx tsx --test server/__tests__/console-truth-rails.test.ts
 *
 * Each defect is STRUCTURAL - a page reading fields off the wrong row, a control that was not on
 * screen, a rule checked on one rail and not the other, a status column read without the fact that
 * overrides it - so the guards read the source and the pure rules are proven in their own suites.
 *
 * STATED LIMIT: nothing here renders a component or calls a route. That the retry button actually
 * refetches, and that the deposit refusal reaches the provider's screen, are live proofs and are
 * not made here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
/** The same file with comment lines dropped, so a claim about the code cannot match a comment. */
const codeOf = (p: string) =>
  read(p)
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");

const PROFILE = "client/src/pages/provider/profile.tsx";
const PROPERTY_CREATE = "client/src/pages/provider/property-create.tsx";
const AVAILABILITY = "client/src/pages/provider/availability.tsx";
const ROUTES = "server/routes.ts";
const DRAWER = "client/src/components/provider/pricing-fees-drawer.tsx";
const OFFERINGS = "client/src/components/backoffice/my-offerings-table.tsx";
const CATALOG = "client/src/pages/expert/catalog.tsx";
const SHARE_TOOLS = "client/src/components/backoffice/share-tools.tsx";

// -- P0-6: the provider profile reads fields that exist -----------------------------------------

test("P0-6: the page no longer reads business fields off the account", () => {
  const code = codeOf(PROFILE);
  for (const field of ["businessName", "businessType", "address", "phone", "website", "amenities", "capacities", "photos"]) {
    assert.doesNotMatch(
      code,
      new RegExp(`user\\?\\.${field}\\b`),
      `user.${field} is not a users column (shared/models/auth.ts)`,
    );
  }
});

test("P0-6: it reads them off the application row it already fetches", () => {
  const code = codeOf(PROFILE);
  assert.match(code, /providerForm\?\.businessName/);
  assert.match(code, /providerForm\?\.businessType/);
  assert.match(code, /providerForm\?\.mobile/, "the application's phone column is `mobile`");
  assert.match(code, /providerForm\?\.website/);
  assert.match(code, /useQuery<ProviderApplicationView \| null>/, "and the query is typed for them");
});

test("P0-6: the fabricated amenity is gone and nothing stands in for it", () => {
  const code = codeOf(PROFILE);
  // Comment-stripped: the comments here record what the string USED to be, which is the point.
  assert.doesNotMatch(code, /"Service Available"/, "the invented amenity claim");
  assert.match(code, /const amenities: string\[\] = \[\];/, "no account-level amenity exists");
  assert.match(code, /text-amenities-empty/, "and the card says so");
});

test("P0-6: the type line and each contact row draw only when they have a value", () => {
  const code = codeOf(PROFILE);
  // An icon beside an empty line reads as a load failure on every provider's page.
  assert.match(code, /\{businessInfo\.type && \(/);
  assert.match(code, /\{businessInfo\.address && \(/);
  assert.match(code, /text-contact-empty/, "and the whole-card absence is stated once");
});

test("P0-6: photos come from the five slots the application row has", () => {
  const code = codeOf(PROFILE);
  assert.match(code, /providerForm\?\.photo1/);
  assert.match(code, /providerForm\?\.photo5/);
  assert.match(code, /\.filter\(\(photo\) => photo\.url\.length > 0\)/, "an empty slot is not a photo");
});

// -- P0-7: a failed neighborhood read is not a dead end -----------------------------------------

test("P0-7: the page tells a failed catalog read from an empty one", () => {
  const code = codeOf(PROPERTY_CREATE);
  assert.match(code, /isError: neighborhoodsFailed/, "the failure is read at all");
  assert.match(code, /neighborhoodCatalogState\(neighborhoodsLoaded, neighborhoodsFailed\)/);
  assert.match(
    code,
    /neighborhoodCatalog === "failed",\s*\n?\s*\);/,
    "and the failure is passed to the step's own rule",
  );
});

test("P0-7: the failure is surfaced with a retry, and the escape is offered", () => {
  const code = codeOf(PROPERTY_CREATE);
  assert.match(code, /notice-neighborhoods-failed/);
  assert.match(code, /button-retry-neighborhoods/);
  assert.match(code, /refetchNeighborhoods\(\)/);
  assert.match(
    code,
    /allNeighborhoods\.length > 0 \|\| neighborhoodCatalog === "failed"/,
    "the unlisted escape renders when there is nothing to pick",
  );
});

test("P0-7: an empty picker is not shown for a catalog that failed to load", () => {
  // "No neighborhood listed yet." is a claim about the catalog, not about the read.
  const code = codeOf(PROPERTY_CREATE);
  assert.match(code, /!propNeighborhoodUnlisted && neighborhoodCatalog !== "failed"/);
});

// -- P0-8: the end time exists, and one rule governs both rails ---------------------------------

test("P0-8: the weekly editor has an End time control", () => {
  const code = codeOf(AVAILABILITY);
  assert.match(code, /input-patterns-end/, "the field the server was refusing was not on screen");
  assert.match(code, /setTimeForAll\("endTime", e\.target\.value\)/);
});

test("P0-8: setting a start carries an end that would fall behind it", () => {
  const code = codeOf(AVAILABILITY);
  assert.match(code, /function setStartTimeForAll/);
  assert.match(
    code,
    /endTime: availabilityWindowValid\(val, r\.endTime\) \? r\.endTime : defaultEndFor\(val\)/,
    "an end the provider chose is left alone; one that is now invalid is moved",
  );
});

test("P0-8: Save is not offered for a window the route will refuse", () => {
  const code = codeOf(AVAILABILITY);
  assert.match(code, /const windowInvalid = rows\.length > 0 && rows\.some/);
  assert.match(code, /disabled=\{windowInvalid \|\| saveMutation\.isPending\}/);
  assert.match(code, /text-patterns-window-invalid/, "and it says why");
});

test("P0-8: both availability rails ask the one shared rule", () => {
  const code = codeOf(ROUTES);
  const uses = code.match(/availabilityWindowValid\(/g) ?? [];
  assert.ok(uses.length >= 2, `the weekly rail and the one-off rail (saw ${uses.length})`);
  assert.doesNotMatch(
    code,
    /if \(p\.endTime <= p\.startTime\)/,
    "the hand-written comparison is replaced, not left beside the shared rule",
  );
  assert.match(code, /AVAILABILITY_WINDOW_COPY\.endAfterStart/, "and the sentence comes from one place");
});

test("P0-8: the one-off rail checks the window before it writes", () => {
  const code = codeOf(ROUTES);
  const at = code.indexOf('app.post("/api/provider/availability"');
  assert.ok(at > 0, "the one-off rail is still there");
  const body = code.slice(at, at + 2000);
  const guard = body.indexOf("availabilityWindowValid(");
  const write = body.indexOf("createVendorAvailabilitySlot");
  assert.ok(guard > 0 && guard < write, "refused before the slot is created");
});

// -- P0-10: a deposit that is on is one a checkout can read -------------------------------------

test("P0-10: both listing write rails refuse an incomplete deposit", () => {
  const code = codeOf(ROUTES);
  const uses = code.match(/depositConfigProblem\(/g) ?? [];
  assert.ok(uses.length >= 2, `the create rail and the update rail (saw ${uses.length})`);
  assert.match(code, /code: DEPOSIT_CONFIG_REFUSAL/);
});

test("P0-10: the update rail judges the MERGED set, not the patch alone", () => {
  // A PATCH that touches one deposit field says nothing about the other three.
  const code = codeOf(ROUTES);
  const at = code.indexOf('app.patch("/api/provider/services/:id"');
  const body = code.slice(at, at + 6000);
  assert.match(body, /hasOwnProperty\.call\(input, "depositType"\)/);
  assert.match(body, /\(ownedService as any\)\.depositType/, "the stored row supplies what the patch omits");
});

test("P0-10: the drawer will not offer Save for a deposit with nothing behind it", () => {
  const code = codeOf(DRAWER);
  assert.match(code, /const depositProblem = depositConfigProblem\(state\)/);
  assert.match(code, /disabled=\{saveMutation\.isPending \|\| depositProblem !== null\}/);
  assert.match(code, /text-pf-deposit-incomplete/, "and it names the missing answer");
  assert.match(code, /DEPOSIT_CONFIG_COPY\[depositProblem\]/, "from the shared copy, not a restated one");
});

test("P0-10: the payload builder is unchanged and does not re-state the bounds", () => {
  // It serialises the state faithfully; coherence is the one rule's question, asked twice (surface
  // and writer) and not a third time here.
  const code = codeOf("client/src/lib/pricing-fees.ts");
  assert.match(code, /depositType: state\.depositEnabled \? \(state\.depositType \|\| null\) : null/);
  assert.doesNotMatch(code, /depositConfigProblem/);
});

// -- P0-5: a paused ready-made reads as paused --------------------------------------------------

test("P0-5: the catalog table asks the one on-sale sentence", () => {
  const code = codeOf(OFFERINGS);
  assert.match(code, /import \{ isOnSale \} from "@shared\/ready-made-review-level"/);
  assert.match(code, /const onSale = isOnSale\(\{ status: r\.status, active: r\.active, pausedAt \}\)/);
});

test("P0-5: a paused ready-made is labelled Paused, not Approved", () => {
  const code = codeOf(OFFERINGS);
  assert.match(code, /const approval = pausedAt \? "paused" : \(r\.status \?\? "unknown"\)/);
  assert.match(code, /paused: "Paused"/, "and the label exists");
  assert.doesNotMatch(
    codeOf(OFFERINGS).slice(codeOf(OFFERINGS).indexOf("paused: \"Paused\"")),
    /paused: "bg-green/,
    "never the green class",
  );
});

test("P0-5: a listing that is not on sale offers no View link", () => {
  const code = codeOf(OFFERINGS);
  assert.match(code, /publicHref: onSale \? `\/ready-made\/\$\{r\.id\}` : null/);
  assert.doesNotMatch(
    code,
    /publicHref: approval === "approved" \? `\/ready-made/,
    "the status-only test is gone, not left beside the fix",
  );
});

test("P0-5: the Live storefront count excludes a paused ready-made", () => {
  const code = codeOf(CATALOG);
  assert.match(code, /isOnSale\(\{ status: r\.status, active: r\.active/);
  assert.doesNotMatch(
    code,
    /listings \?\? \[\]\)\.filter\(\(r: any\) => r\.status === "approved"\)/,
    "the status-only count is replaced",
  );
});

test("P0-5: the share link rides the same gate as the View link", () => {
  // `copyShareLink` and the share dialog both bail on a null publicHref, so a paused trip cannot
  // be shared to a page that 404s either.
  const code = codeOf(OFFERINGS);
  assert.match(code, /if \(!row\.publicHref\) return;/);
  assert.match(code, /shareTarget && shareTarget\.publicHref/);
});

// -- P0-15: the four ready-made cards -----------------------------------------------------------

test("P0-15: the false claim is gone for ready-made trips", () => {
  const code = codeOf(SHARE_TOOLS);
  // The sentence survives for lanes that genuinely have no cards; what changed is that the
  // ready_made lane no longer reaches it.
  assert.match(code, /offering\.lane === "ready_made" \?/);
  const at = code.indexOf('offering.lane === "ready_made" ?');
  const fallbackAt = code.indexOf("Share images aren't available for");
  assert.ok(at > 0 && at < fallbackAt, "the ready-made branch is checked before the fallback");
});

test("P0-15: all four formats the server renders are offered", () => {
  const code = codeOf(SHARE_TOOLS);
  for (const format of ["cover", "map", "story", "og"]) {
    assert.match(code, new RegExp(`format: "${format}" as const`), format);
  }
  assert.match(code, /\/api\/share-image\/ready-made\/\$\{id\}\.png\?format=\$\{format\}/);
});

test("P0-15: a card that 404s collapses instead of showing a broken image", () => {
  // `map` is legitimately not served while a located stop's point is Google (GC-1).
  const code = codeOf(SHARE_TOOLS);
  assert.match(code, /onError=\{\(\) => setHiddenCards/);
  assert.match(code, /hiddenCards\.length === READY_MADE_SHARE_CARDS\.length/, "and all-four-absent is stated");
  assert.match(code, /setHiddenCards\(\[\]\);/, "reset per offering, so absences do not carry over");
});

test("P0-15: the map card carries the same sequence-not-routing line the service card does", () => {
  assert.match(read(SHARE_TOOLS), /Shows your stops in order/);
});

test("P0-15: the link-preview card offers no Instagram action", () => {
  const code = codeOf(SHARE_TOOLS);
  assert.match(code, /format: "og" as const, label: "[^"]+", instagram: false/);
});
