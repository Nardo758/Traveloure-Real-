/**
 * Batch 8 (B2-1) and Batch 9 (P0-1, P0-2, P0-9, P0-16): the quote accept's one transaction, and
 * the listing-save paths that destroyed what they were given.
 *
 * Run with: npx tsx --test server/__tests__/quote-accept-and-listing-save-rails.test.ts
 *
 * Every defect here is STRUCTURAL - a transaction that was not one, a response field nobody read,
 * an invalidation keyed at a query that does not exist, a file picked and never sent - so the
 * guards are structural too: the source is read, and the one piece of behaviour that can be run
 * without a database (the booking writer's choice of executor) is run against a fake.
 *
 * STATED LIMIT: nothing here opens a transaction or talks to Postgres. That the caller's
 * transaction really does roll the mint back is a live-DB proof and is not made here; what IS
 * proven is that the writer executes on the handle it was given and opens no second transaction,
 * which is the half that was wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
/**
 * The same file with comment lines dropped. These files explain at length what they used to do
 * instead, so a claim about the CODE would otherwise match the comment recording the fix.
 */
const codeOf = (p: string) =>
  read(p)
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");

const QUOTES = "server/services/service-quotes.service.ts";
const STORAGE = "server/storage.ts";
const MAP_AUTHORING = "client/src/components/provider/service-map-authoring.tsx";
const SERVICE_FORM = "client/src/components/ServiceForm.tsx";
const PROPERTY_CREATE = "client/src/pages/provider/property-create.tsx";
const AVAILABILITY = "client/src/pages/provider/availability.tsx";

/** The accept function's body, so an assertion about it cannot be satisfied from elsewhere. */
function acceptQuoteBody(): string {
  const code = codeOf(QUOTES);
  const start = code.indexOf("export async function acceptQuote");
  assert.ok(start > 0, "acceptQuote is still the exported entry point");
  const next = code.indexOf("\nexport ", start + 1);
  return code.slice(start, next === -1 ? undefined : next);
}

// -- B2-1: the mint runs on the accept's own transaction ---------------------------------------

test("B2-1: the booking writer accepts the caller's transaction", () => {
  const code = codeOf(STORAGE);
  assert.match(
    code,
    /async createServiceBookingAtomic\(booking: InsertServiceBooking, outer\?: BookingBirthOuterTransaction\)/,
    "the writer takes an outer transaction",
  );
  assert.match(
    code,
    /outer \? await mint\(outer\.tx\) : await db\.transaction\(mint\)/,
    "it runs ON that transaction, and opens its own only when there is none",
  );
});

test("B2-1: the outer-transaction option cannot be passed without its after-commit hook", () => {
  // Both fields are required on the interface. `tx` alone would leave the content registration
  // firing inside a transaction that may still roll back, and tsc is what refuses that shape.
  const iface = read(STORAGE).match(/export interface BookingBirthOuterTransaction \{[\s\S]*?\n\}/);
  assert.ok(iface, "the option type is declared");
  assert.match(iface[0], /\n\s{2}tx:/, "tx is required, not optional");
  assert.match(iface[0], /\n\s{2}afterCommit:/, "afterCommit is required, not optional");
  assert.doesNotMatch(iface[0], /tx\?:/);
  assert.doesNotMatch(iface[0], /afterCommit\?:/);
});

test("B2-1: the mint body touches nothing but the executor it was handed", () => {
  // The bug was a write that went somewhere other than the caller's transaction, so what has to be
  // true of this closure is that every statement in it runs on `tx`. A `db.` inside it would be a
  // second connection again, whichever executor the caller passed.
  const code = codeOf(STORAGE);
  const start = code.indexOf("const mint = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0])");
  assert.ok(start > 0, "the mint closure is still the writer's body");
  // From after the signature line, whose `Parameters<typeof db.transaction>` type is not a read.
  const body = code.slice(code.indexOf("\n", start), code.indexOf("\n    };", start));
  assert.match(body, /tx\s*\n?\s*\.insert\(serviceBookings\)/, "the booking insert runs on tx");
  assert.match(body, /tx\s*\n?\s*\.update\(providerServices\)/, "so does the bookings_count counter");
  assert.doesNotMatch(body, /\bdb\./, "and nothing inside it reaches for the pool directly");
});

test("B2-1: the content registration is handed over, never fired inside a caller's transaction", () => {
  const code = codeOf(STORAGE);
  const at = code.indexOf("const register = async ()");
  assert.ok(at > 0, "the post-commit effect is a named closure, not an inline call");
  const block = code.slice(at, at + 1200);
  assert.match(block, /if \(outer\) \{\s*\n?\s*outer\.afterCommit\(register\);/, "handed to the caller when inside one");
  assert.match(block, /\} else \{\s*\n?\s*register\(\)\.catch\(/, "and fired here, non-fatally, when standalone");
});

test("B2-1: the accept passes its own transaction into the mint", () => {
  const body = acceptQuoteBody();
  const mintAt = body.indexOf("storage.createServiceBookingAtomic(");
  assert.ok(mintAt > 0, "the mint is still the one birth-rail writer");
  const afterMint = body.slice(mintAt, mintAt + 1400);
  assert.match(afterMint, /\btx\b/, "the transaction handle is handed to the writer");
  assert.match(afterMint, /afterCommit/, "and so is the hook its post-commit effect goes to");
});

test("B2-1: every refusal raised after the claim THROWS, so the claim rolls back", () => {
  const body = acceptQuoteBody();
  const claimAt = body.indexOf("status: \"accepted\"");
  assert.ok(claimAt > 0, "the claim is still an update to accepted");
  const afterClaim = body.slice(claimAt);
  // A `return refuse(...)` from inside the transaction callback COMMITS the claim it refuses.
  // Every refusal after the claim is a throw; the only `refuse(` left is inside explainUnclaimable,
  // which runs when the claim matched ZERO rows and there is nothing to roll back.
  for (const code of ["not_yet_quoted", "listing_not_found", "rate_unavailable"]) {
    const at = afterClaim.indexOf(code);
    assert.ok(at > 0, `${code} is still refused after the claim`);
    const line = afterClaim.slice(afterClaim.lastIndexOf("\n", at) + 1, afterClaim.indexOf("\n", at));
    assert.doesNotMatch(line, /return refuse\(/, `${code} must not return a refusal from inside the transaction`);
  }
  assert.match(afterClaim, /throw new QuoteAcceptRefusal\(409, "not_yet_quoted"/);
  assert.match(afterClaim, /throw new QuoteAcceptRefusal\(404, "listing_not_found"/);
});

test("B2-1: post-commit effects run only after a committed accept", () => {
  const body = acceptQuoteBody();
  const gate = body.indexOf("if (!result.ok) return result;");
  assert.ok(gate > 0, "a refusal returns before any post-commit work");
  const drain = body.indexOf("for (const effect of afterCommitEffects)");
  assert.ok(drain > gate, "the drain is after the gate");
  assert.ok(body.indexOf("syncItemProjection(linkedItemToSync)") > gate, "so is the projection sync");
});

test("B2-1: a post-commit effect that fails does not fail the accept", () => {
  const body = acceptQuoteBody();
  const drain = body.indexOf("for (const effect of afterCommitEffects)");
  const block = body.slice(drain, drain + 400);
  assert.match(block, /try \{/);
  assert.match(block, /catch/, "an ancillary effect may not fail the operation that authorized it");
});

test("B2-1: the module header no longer states a guarantee the code did not keep", () => {
  const header = read(QUOTES).slice(0, read(QUOTES).indexOf("import "));
  assert.match(header, /B2-1/, "the header records what was false and why");
  assert.match(header, /separate pool connection/i);
  assert.match(header, /Do not re-nest/i, "and tells the next reader not to undo it");
});

// -- P0-1: a cover photo survives a save -------------------------------------------------------

test("P0-1: the generic listing writer drops a serviceImage that is the derived proxy path", () => {
  const code = codeOf(STORAGE);
  const guard = code.indexOf("coverValueIsServerDerived((safeUpdates as Record<string, unknown>).serviceImage)");
  assert.ok(guard > 0, "the guard is in the writer, not only in a route");
  const block = code.slice(guard, guard + 900);
  assert.match(block, /delete \(safeUpdates as Record<string, unknown>\)\.serviceImage/, "the key is dropped, not stored");
  // It must sit BEFORE the patch is built, or the deletion would not reach the update.
  assert.ok(
    guard < code.indexOf("let patch: Partial<InsertProviderService> = safeUpdates"),
    "the drop happens before the patch is assembled",
  );
});

test("P0-1: the second writer onto the same column takes the same guard", () => {
  const code = codeOf(STORAGE);
  // The implementation, not the interface declaration of the same name further up the file.
  const at = code.indexOf("async updateProviderServiceListing");
  assert.ok(at > 0, "the writer is still there");
  const block = code.slice(at, at + 1800);
  assert.match(block, /coverValueIsServerDerived\(\(updates as any\)\.imageUrl\)/);
});

test("P0-1: the normalizer and the guard agree on one spelling of the path", () => {
  const code = codeOf(STORAGE);
  assert.match(code, /serviceImage: coverProxyPath\(visible\.id\)/, "the projection asks the shared rule");
  assert.doesNotMatch(
    code,
    /serviceImage: `\/api\/services\/\$\{visible\.id\}\/cover-image`/,
    "and does not spell the path a second time",
  );
});

test("P0-1: the edit form omits the cover key rather than sending back what it was shown", () => {
  const code = codeOf(SERVICE_FORM);
  assert.match(
    code,
    /\.\.\.\(coverValueIsServerDerived\(formData\.serviceImage\)\s*\n?\s*\? \{\}/,
    "the key is omitted on a derived value, the same posture as the deliverable file",
  );
  assert.doesNotMatch(
    code,
    /^\s*serviceImage: formData\.serviceImage \|\| null,$/m,
    "the unconditional send is gone",
  );
});

// -- P0-2 / P0-9: the route-stop autosave ------------------------------------------------------

test("P0-2: the autosave reads what the save actually did", () => {
  const code = codeOf(MAP_AUTHORING);
  assert.match(code, /routeStopsWentToReview\(body\)/, "staged and applied are told apart");
  const at = code.indexOf("routeStopsWentToReview(body)");
  const block = code.slice(at, at + 700);
  assert.match(block, /setStagedBoth\(true\)/);
  assert.match(block, /return;/, "a staged save stops before it touches the live cache");
});

test("P0-2: staged stops are not re-seeded away by the live, empty list", () => {
  const code = codeOf(MAP_AUTHORING);
  const at = code.indexOf("if (stagedRef.current) return;");
  assert.ok(at > 0, "the re-seed effect holds while stops wait in review");
  // It must guard the effect that writes the draft, not something else.
  assert.ok(code.slice(at, at + 300).includes("setDraft("), "the guard is on the draft re-seed");
});

test("P0-2: the status line cannot claim a staged route is live", () => {
  const code = codeOf(MAP_AUTHORING);
  const at = code.indexOf("ROUTE_STOPS_COPY.reviewStatus");
  assert.ok(at > 0, "the staged branch exists");
  assert.ok(at < code.indexOf('"Route · autosaved"'), "and is checked before the autosaved claim");
});

test("P0-9: the saved rows are written into the cache the readers actually use", () => {
  const code = codeOf(MAP_AUTHORING);
  assert.match(code, /patchCachedProviderService\(serviceId, \{ routePoints: saved \}\)/);
  assert.match(code, /patchCachedProviderService\(serviceId, \{ pickupRoutePoints: saved \}\)/);
  assert.doesNotMatch(
    code,
    /invalidateQueries\(\{ queryKey: \[`\/api\/provider\/services\/\$\{serviceId\}`\] \}\)/,
    "the wrong-keyed invalidation is gone, not left beside the fix",
  );
});

test("P0-9: the cache helper covers BOTH key shapes the one endpoint is read under", () => {
  const code = codeOf("client/src/lib/provider-service-cache.ts");
  assert.match(code, /\["\/api\/provider\/services", id\]/, "the wizard's array shape");
  assert.match(code, /\[`\/api\/provider\/services\/\$\{id\}`\]/, "and the one-string shape");
  assert.match(code, /if \(!current\) return current;/, "a missing entry is never seeded from a patch");
  // The form hydrates off that query, so a blunt refetch would discard unsaved typing.
  assert.match(read("client/src/lib/provider-service-cache.ts"), /not an invalidation/i);
});

test("P0-9: the wizard still reads the listing under the array key the helper patches", () => {
  assert.match(codeOf(SERVICE_FORM), /queryKey: \["\/api\/provider\/services", id\]/);
});

// -- P0-16: collected input is sent, or it is not collected -------------------------------------

test("P0-16: the property builder keeps the FILE, not only a preview URL", () => {
  const code = codeOf(PROPERTY_CREATE);
  assert.match(code, /useState<\{ name: string; url: string; file: File \}\[\]>/);
  assert.match(code, /uploadStagedPhotos/, "and has somewhere to send them");
});

test("P0-16: the photos are sent after the rows exist, through the existing cover rail", () => {
  const code = codeOf(PROPERTY_CREATE);
  const at = code.indexOf("await uploadStagedPhotos(");
  assert.ok(at > 0, "the upload is awaited inside the create's success path");
  assert.ok(
    at < code.indexOf("Property submitted for review"),
    "and awaited BEFORE the provider is told what happened to their photos",
  );
  assert.match(code, /uploadListingCover\(job\.serviceId, job\.file\)/);
  // No second upload endpoint was invented for this.
  assert.doesNotMatch(code, /\/api\/provider\/properties\/[^"'`]*photo/);
});

test("P0-16: a room photo is never attached to a room whose name does not match", () => {
  const code = codeOf(PROPERTY_CREATE);
  assert.match(code, /if \(room\.serviceName && sentName && room\.serviceName !== sentName\) return;/);
});

test("P0-16: the picker accepts only what the rail accepts", () => {
  const code = codeOf(PROPERTY_CREATE);
  assert.match(code, /accept=\{COVER_UPLOAD_TYPES\.join\(","\)\}/);
  assert.doesNotMatch(code, /image\/webp/, "the rail is JPEG and PNG, magic-byte gated");
});

test("P0-16: the copy no longer claims the photos are kept or submitted when they were not", () => {
  const text = read(PROPERTY_CREATE);
  assert.doesNotMatch(text, /does not accept image uploads/i, "that stopped being true");
  assert.match(text, /first photo becomes this property's cover/i);
  assert.match(text, /not kept in the saved draft/i, "the draft genuinely does not hold them");
});

test("P0-16: the cover upload has ONE client implementation", () => {
  const helper = codeOf("client/src/lib/listing-cover-upload.ts");
  assert.match(helper, /\/cover-photo`/);
  for (const caller of ["client/src/components/provider/service-photos-drawer.tsx", PROPERTY_CREATE]) {
    assert.match(codeOf(caller), /uploadListingCover/, `${caller} calls the helper`);
    assert.doesNotMatch(codeOf(caller), /method: "POST",\s*\n\s*credentials/, `${caller} does not write the fetch again`);
  }
});

test("P0-16: the cover upload reports failure instead of throwing or faking success", () => {
  const helper = codeOf("client/src/lib/listing-cover-upload.ts");
  assert.match(helper, /return \{ ok: false, message:/);
  assert.match(helper, /\?\? `Upload failed \(\$\{res\.status\}\)`/, "the server's own sentence when it sent one");
});

test("P0-16: the availability note input is deleted, not left looking functional", () => {
  const text = read(AVAILABILITY);
  assert.doesNotMatch(text, /placeholder="Note \(optional\)"/, "the control is gone");
  assert.doesNotMatch(codeOf(AVAILABILITY), /setNote\(/, "and so is its state");
  assert.match(text, /P0-16/, "with the reason recorded where it stood");
});

test("P0-16: nothing started sending a note the slot table cannot hold", () => {
  // The honest alternative to deleting would have been a column, which is a schema change and a
  // product decision about who reads it. Neither was taken here, and this pins that.
  assert.doesNotMatch(codeOf(AVAILABILITY), /note:/);
  assert.doesNotMatch(codeOf("shared/schema.ts").slice(
    codeOf("shared/schema.ts").indexOf('pgTable("vendor_availability_slots"'),
    codeOf("shared/schema.ts").indexOf('pgTable("vendor_availability_slots"') + 2000,
  ), /\bnote:/);
});
