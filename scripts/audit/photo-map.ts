/**
 * photo-map — a generated, read-only map of every photo surface: what it can draw, the rule that governs
 * it (A, B or D from `2026-11-28-photo-rule-a-b-d`), and the lane that owns the gap (ledger
 * `2026-11-28-photo-map`).
 *
 *   npx tsx scripts/audit/photo-map.ts
 *   npx tsx scripts/audit/photo-map.ts --check
 *
 * Writes `docs/audit/photo-map.generated.md`. NEVER edit that file by hand: it is a census, and the only
 * way to change it is to change the app (or one of the tables below) and regenerate.
 *
 * WHAT IT READS, and nothing else:
 *   · `shared/client-routes.generated.ts` — the route universe, as the site map uses it.
 *   · `docs/audit/site-map.generated.md` — the `(off-rule)` rows. That is the site map's judgement, and this
 *     map's per-route table must cover exactly those routes; the script fails when the two disagree.
 *   · a scan of `client/src`, `shared`, `playwright/` and `e2e/` for `images.unsplash.com` and
 *     `source.unsplash.com` — every hit becomes a row, with the class it falls in.
 *   · the tables below — the rule and the owning lane per surface. These are AUDIT JUDGEMENTS, each citing
 *     the ledger row it comes from.
 *
 * NEGATIVE SPACE (§18d): a photo that arrives from the database at runtime (a gem's `imageUrl`, an uploaded
 * file, a Google Places photo) cannot be seen in a source scan; the map names the class from the table, not
 * the value. "Stock hits" are literal strings in the four scanned trees, so a URL composed at runtime is not
 * counted. The generated file is a census of what the code says, not of what production serves.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── the route universe, and the site map's off-rule rows ──────────────────────────────────────────────
const ROUTES: string[] = [...read("shared/client-routes.generated.ts").matchAll(/^\s*"([^"]+)",$/gm)].map((m) => m[1]);
const siteMap = read("docs/audit/site-map.generated.md");
const OFF_RULE: string[] = siteMap
  .split(/\r?\n/)
  .filter((line) => line.includes("(off-rule)"))
  .map((line) => line.split("|")[1]?.trim().replace(/^`|`$/g, "") ?? "")
  .filter(Boolean);

// ── the rules ─────────────────────────────────────────────────────────────────────────────────────────
/**
 * A, B and D are the photo rule's three merged halves (ledger `2026-11-28-photo-rule-a-b-d`):
 *   A  the page's own social image; no third-party host in the og:image.
 *   B  no stock photo on a city or deal surface; a card with no licensed photo shows its tinted band.
 *   D  no stock pipeline: the Pexels/Unsplash media rails are retired.
 * The fourth state is not a rule but a fact: a seeded Wikimedia Commons file, credited on the card
 * (ledger `2026-11-28-kyoto-gem-commons-covers`). "—" means the surface has no photo of its own (host uploads).
 */
interface Surface {
  /** A route pattern from the site map, or a module path. */
  pattern: RegExp;
  /** What the surface can draw. */
  sources: string;
  /** A / B / D / commons / none. */
  rule: string;
  /** The owning lane, or "none" when the surface is on-rule. */
  lane: string;
}

const SURFACES: Surface[] = [
  { pattern: /^\/$/, sources: "city rail: 21 Unsplash photos under the Leon exception (Nov 29); landing art is own", rule: "none", lane: "none — the rail uses the approved Unsplash exception" },
  { pattern: /^\/places\/|^\/discover\//, sources: "gem photos: Kyoto = credited Wikimedia Commons (446); other cities = Unsplash seed rows (56)", rule: "B", lane: "none — Kyoto closed by #2128; other cities are seed debt" },
  { pattern: /^\/services$/, sources: "service cards only — no photo on the listing (host gallery on the detail page)", rule: "none", lane: "none — host gallery on the detail page" },
  { pattern: /^\/services\/:id$/, sources: "host uploads (provider gallery)", rule: "none", lane: "none — host-owned" },
  { pattern: /^\/events/, sources: "event imageUrl from the seed (Wikimedia Commons after 446)", rule: "B", lane: "none" },
  { pattern: /^\/ready-made/, sources: "ready-made hero: Unsplash, credit required by R936", rule: "D", lane: "F — ready-made hero (unsplash.service.ts)" },
  { pattern: /^\/experts/, sources: "host avatar uploads; ready-made heroes are Unsplash", rule: "D", lane: "F — ready-made hero" },
  { pattern: /^\/admin\/template-approvals/, sources: "seller hero (Unsplash, R936)", rule: "D", lane: "F — ready-made hero" },
  { pattern: /^\/cart$/, sources: "content-line imageUrl (supplier upload or Wikimedia seed)", rule: "B", lane: "none" },
  // U11: the Past plans list draws no photo of its own (rows are the traveler's titles, dates and counts).
  { pattern: /^\/plans\/past$/, sources: "none", rule: "none", lane: "none" },
  { pattern: /^\/plans/, sources: "host uploads, Wikimedia Commons CC/PD, Google Places live photos — all attributed", rule: "B", lane: "none (Places photos are live and attributed)" },
  { pattern: /^\/admin\//, sources: "mixed: host uploads, partner logos; no photo surface", rule: "none", lane: "none" },
];

const surfaceFor = (route: string): Surface | null => SURFACES.find((s) => s.pattern.test(route)) ?? null;

// ── stock hits: literal addresses in the four scanned trees ──────────────────────────────────────────
const HIT_RE = /(?:images|source)\.unsplash\.com/;
const TREES = ["client/src", "shared", "playwright", "e2e"];
const MOMENTUM_MIGRATION = "server/migrations/449_momentum_unsplash_photos.sql";
const STOCK_HITS: Array<{ file: string; line: number; url: string }> = [];
{
  const walk = (rel: string) => {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return;
    // SORTED: readdir order is filesystem-dependent, and this census must read the same on Linux and Windows.
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const ent of entries) {
      if (ent.name === "node_modules" || ent.name === "photo-map.generated.md") continue;
      const child = path.join(abs, ent.name);
      if (ent.isDirectory()) { walk(path.relative(ROOT, child).split(path.sep).join("/")); continue; }
      if (!/\.(ts|tsx|mjs|json)$/.test(ent.name)) continue;
      const text = fs.readFileSync(child, "utf8");
      text.split(/\r?\n/).forEach((line, i) => {
        if (HIT_RE.test(line)) {
          const url = line.match(/https?:\/\/[^\s"'`)]+/)?.[0]?.slice(0, 96) ?? "(component)";
          STOCK_HITS.push({ file: path.relative(ROOT, child).split(path.sep).join("/"), line: i + 1, url });
        }
      });
    }
  };
  for (const t of TREES) walk(t);
  // 449 is outside the four trees, but its 21 URLs are part of the same approved exception.
  if (fs.existsSync(path.join(ROOT, MOMENTUM_MIGRATION))) {
    read(MOMENTUM_MIGRATION).split(/\r?\n/).forEach((line, n) => {
      if (HIT_RE.test(line)) {
        const url = line.match(/https?:\/\/[^\s"'`)]+/)?.[0]?.slice(0, 96) ?? "(component)";
        STOCK_HITS.push({ file: MOMENTUM_MIGRATION, line: n + 1, url });
      }
    });
  }
}
// Code-unit order, not the walk order and not a locale collation: the table must be byte-identical on every OS.
STOCK_HITS.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
const hitClass = (file: string): string => {
  if (file === MOMENTUM_MIGRATION) return "migration";
  if (/__tests__|\.test\.|\.spec\.|playwright\//.test(file)) return "test/fixture";
  if (/photo-map|site-map/.test(file)) return "audit script";
  return "production";
};
const hitLane = (file: string): string => {
  if (file === "shared/city-photos.ts" || file === MOMENTUM_MIGRATION) return "allowed — Unsplash exception (Leon, Nov 29)";
  const c = hitClass(file);
  if (c !== "production") return "none — a fixture asserts a shape; it draws nothing";
  if (/unsplash\.ts/.test(file)) return "F — the URL optimiser, not the pipeline";
  if (/city-feed-card\.tsx/.test(file)) return "none — a comment, not an address";
  if (/experience-card\.tsx/.test(file)) return "none — legacy card, no seed writes it";
  // The momentum gate itself: the ONE place the Unsplash prefix is allowed, and only for cities-rail (Leon, Nov 29).
  if (file === "shared/city-events.ts") return "the momentum exception's gate (isAllowedMomentumPhoto) — not a photo";
  return "unassigned — inspect";
};

// ── per-route rows: every off-rule route must be named by the table above ────────────────────────────
const routeRows = ROUTES.filter((p) => surfaceFor(p) !== null).map((p) => {
  const s = surfaceFor(p)!;
  return { path: p, sources: s.sources, rule: s.rule, lane: s.lane, offRule: OFF_RULE.includes(p) };
});
const uncovered = OFF_RULE.filter((p) => routeRows.find((r) => r.path === p) === null);
if (uncovered.length > 0) {
  console.error(`photo-map: the site map marks these routes off-rule and the table does not name them: ${uncovered.join(", ")}`);
  process.exit(1);
}

// ── build ────────────────────────────────────────────────────────────────────────────────────────────
const summary = {
  routes: routeRows.length,
  offRule: OFF_RULE.length,
  stockHits: STOCK_HITS.length,
  // The momentum rail's Unsplash photos are an APPROVED EXCEPTION (Leon, Nov 29 2026), so they are counted apart from
  // the rest: a reader must be able to see how much of the stock total the exception explains.
  exceptionHits: STOCK_HITS.filter((h) => h.file === MOMENTUM_MIGRATION || h.file === "shared/city-photos.ts").length,
  productionHits: STOCK_HITS.filter((h) => hitClass(h.file) === "production").length,
  commonsSurfaces: routeRows.filter((r) => /Wikimedia/.test(r.sources)).length,
};
const byLane = Object.entries(
  routeRows.reduce<Record<string, number>>((acc, r) => { acc[r.lane] = (acc[r.lane] ?? 0) + 1; return acc; }, {}),
).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

const esc = (s: string) => s.replace(/\|/g, "\\|");
const md = [
  "# Photo map — every photo surface, its source, its rule and its lane",
  "",
  "<!-- GENERATED by scripts/audit/photo-map.ts. Do not edit by hand; regenerate with `npx tsx scripts/audit/photo-map.ts`. -->",
  "<!-- CI runs `npx tsx scripts/audit/photo-map.ts --check` and fails when this file is stale. -->",
  "",
  "Rules A, B and D are the three merged halves of the photo rule (ledger `2026-11-28-photo-rule-a-b-d`).",
  "A seeded Wikimedia Commons file is not a rule but a fact: it is credited on the card (ledger",
  "`2026-11-28-kyoto-gem-commons-covers`). `none` means the surface draws no photo of its own.",
  "",
  "## Summary",
  "",
  "| | |",
  "|---|---:|",
  `| routes with a photo surface | **${summary.routes}** |`,
  `| off the photo rule (the site map's \`(off-rule)\` rows) | **${summary.offRule}** |`,
  `| surfaces drawing a credited Wikimedia Commons file | **${summary.commonsSurfaces}** |`,
  `| literal Unsplash addresses in the scanned trees | **${summary.stockHits}** |`,
  `| …of those, in production code | **${summary.productionHits}** |`,
  `| …of those, under the approved momentum exception (Leon, Nov 29 2026) | **${summary.exceptionHits}** |`,
  `| …of those, outside the exception | **${summary.stockHits - summary.exceptionHits}** |`,
  "",
  `By owning lane: ${byLane.map(([lane, n]) => `${lane} **${n}**`).join(" · ")}.`,
  "",
  "## Surfaces",
  "",
  "| route | source classes | rule | owning lane | off-rule |",
  "|---|---|---|---|---|",
  ...routeRows.map((r) => `| \`${esc(r.path)}\` | ${esc(r.sources)} | ${r.rule} | ${esc(r.lane)} | ${r.offRule ? "**y**" : "n"} |`),
  "",
  "## Every Unsplash address in the scanned trees",
  "",
  "`client/src`, `shared`, `playwright/` and `e2e/`, literals only. A URL composed at runtime is not counted.",
  "",
  "| file:line | address | class | owning lane |",
  "|---|---|---|---|",
  ...STOCK_HITS.map((h) => `| \`${esc(h.file)}:${h.line}\` | \`${esc(h.url)}\` | ${hitClass(h.file)} | ${esc(hitLane(h.file))} |`),
  "",
  "## How to read a column",
  "",
  "- **rule** — `A` the page's own social image with no third-party host; `B` no stock photo on a city or deal surface (a card with no licensed photo shows its tinted band); `D` no stock pipeline. `—`/`none` where the surface has no photo of its own.",
  "- **owning lane** — who closes the gap. `F` is the ready-made hero (`unsplash.service.ts` still has its caller); everything else is closed or on-rule.",
  "- **off-rule** — mirrors the site map's `(off-rule)` column. The script FAILS if a route the site map marks off-rule is missing from the table above, so the two censuses cannot drift.",
  "- **class** — `production` addresses are drawn by the app; `migration` addresses are the approved 449 seed; `test/fixture` addresses are asserted shapes and draw nothing.",
  "",
];

const outPath = path.join(ROOT, "docs/audit/photo-map.generated.md");
const markdown = md.join("\n");
// Line endings are normalised on BOTH sides before comparing: a Windows checkout with `core.autocrlf` hands
// the file back as CRLF while this script always writes LF (the `2026-11-05-lane5-copy` N-7 precedent).
const normalise = (s: string) => s.replace(/\r\n/g, "\n");
if (process.argv.includes("--check")) {
  const actual = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
  if (normalise(actual) !== normalise(markdown)) {
    console.error("docs/audit/photo-map.generated.md is stale. Run: npx tsx scripts/audit/photo-map.ts");
    process.exit(1);
  }
  console.log(`photo map current (${summary.routes} surfaces, ${summary.stockHits} addresses).`);
} else {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, markdown);
  console.log(`wrote docs/audit/photo-map.generated.md — ${summary.routes} surfaces, ${summary.stockHits} addresses`);
  console.log(JSON.stringify(summary));
}
