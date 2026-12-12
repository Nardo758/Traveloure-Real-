#!/usr/bin/env node
/**
 * check-share-brand — no stock, placeholder or Google image reaches a share card or an `og:image`
 * (P1-8, Leon's approved share-card and OG brand rule; ledger `2026-12-12-share-card-brand-rule`).
 *
 * The rule itself is `shared/share-brand.ts`: a share image is the Traveloure mark, or a licensed
 * photo with its credit, or nothing. This guard holds the half a grep can see - that no forbidden
 * source is written into the code at all.
 *
 * RULES
 *   1. NO file under client/src or server may reference a FORBIDDEN source, except at the
 *      baseline count `scripts/share-brand-baseline.json` records for it. The baseline only
 *      SHRINKS: a file that drops below its count is reported so the number can be lowered, never
 *      raised. A file absent from the baseline holds none.
 *   2. The forbidden list is read FROM `shared/share-brand.ts`, never restated here, so the rule
 *      and its guard cannot disagree (CLAUDE.md 18 rule 1).
 *   3. `shared/share-brand.ts` itself is exempt: it is where the list is written down.
 *
 * THE THREE BASELINED FILES, named so the numbers are not anonymous debt:
 *   - `client/src/pages/layout-mock.tsx` is a real use, on a layout mock page. It is debt with a
 *     count, not a licence; the fix is its own small change.
 *   - `client/src/pages/trip-details.tsx` and `server/utils/html-head.ts` each MENTION a forbidden
 *     source in a comment that records removing it. Counting comments is deliberate (a URL in a
 *     comment is the next person's copy-paste), so these two are baselined rather than exempted,
 *     and they stay printed on every run.
 *
 * NEGATIVE SPACE (CLAUDE.md 18d) - what this CANNOT see, and it is the load-bearing half:
 *   - A forbidden URL built at RUNTIME from parts, or arriving from the database, a partner
 *     response or a model. This guard reads source text; `shareImageSourceForbidden` is the
 *     runtime half and has to be CALLED to help.
 *   - Whether a licensed photo's credit actually RENDERS beside it. That is
 *     `licensedPhotoCredited`'s question, and it is a review question per surface.
 *   - A re-drawn Traveloure wordmark, a logo PNG, or a brand colour approximated in a card. A mark
 *     drawn with shapes is not a URL and cannot be grepped.
 *   - A raw coordinate on a share card. The jitter rule lives in the ready-made share service; a
 *     number is not a hostname.
 *   So a green run means green-within-stated-bounds: no forbidden source is NAMED in the code.
 *
 * Usage: node scripts/check-share-brand.cjs             (lint)
 *        node scripts/check-share-brand.cjs --self-test (fixtures; run in CI immediately before)
 *        node scripts/check-share-brand.cjs --write-baseline (maintainers only, after removing debt)
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const BASELINE_PATH = path.join(__dirname, "share-brand-baseline.json");
const SCAN_DIRS = ["client/src", "server"];
const SCAN_EXTS = new Set([".ts", ".tsx", ".cjs", ".mjs", ".js"]);
/** The file where the rule is written down. It names every forbidden source by definition. */
const RULE_FILE = "shared/share-brand.ts";
/**
 * Test files are skipped. A test that names a forbidden source is PINNING it - asserting a surface
 * does not use it - which is this guard's own purpose, not a breach of it. Stated here and in the
 * negative space above, because it is a real hole: a test that used a forbidden image as a FIXTURE
 * would also pass, and only review catches that.
 */
const isTestFile = (rel) => rel.includes("__tests__/") || /\.test\.[a-z]+$/.test(rel);

/**
 * The forbidden list, read out of the rule module rather than copied.
 *
 * Parsed from the source text so this stays a plain CommonJS script with no build step: the
 * module is TypeScript and cannot be `require`d here. A parse that finds nothing is a FAILURE,
 * never an empty list that would make the guard vacuously green.
 */
function forbiddenSources(ruleSource) {
  const block = ruleSource.match(/FORBIDDEN_SHARE_IMAGE_SOURCES[^=]*=\s*\[([\s\S]*?)\]/);
  if (!block) return null;
  const out = [];
  for (const line of block[1].split("\n")) {
    const withoutComment = line.replace(/\/\/.*$/, "");
    const m = withoutComment.match(/"([^"]+)"/);
    if (m) out.push(m[1].toLowerCase());
  }
  return out.length > 0 ? out : null;
}

function listFiles() {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        walk(full);
      } else if (SCAN_EXTS.has(path.extname(entry.name))) {
        out.push(full);
      }
    }
  };
  for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir));
  return out;
}

/** How many forbidden sources this source text names. Comments count: a URL in a comment is still
 *  the next person's copy-paste. */
function hits(source, forbidden) {
  const lower = source.toLowerCase();
  let n = 0;
  for (const needle of forbidden) {
    let from = 0;
    for (;;) {
      const at = lower.indexOf(needle, from);
      if (at === -1) break;
      n += 1;
      from = at + needle.length;
    }
  }
  return n;
}

function evaluate(sources, baseline, forbidden) {
  const failures = [];
  const shrunk = [];
  for (const [rel, src] of Object.entries(sources)) {
    if (rel === RULE_FILE || isTestFile(rel)) continue;
    const n = hits(src, forbidden);
    const allowed = baseline[rel] ?? 0;
    if (n > allowed) {
      failures.push(`${rel} names ${n} forbidden share-image source(s), baseline allows ${allowed}`);
    } else if (n < allowed) {
      shrunk.push(`${rel}: ${allowed} -> ${n} (lower the baseline)`);
    }
  }
  return { failures, shrunk };
}

function selfTest() {
  const forbidden = ["picsum.photos", "googleusercontent.com"];
  const cases = [
    ["a new file naming picsum fails", () =>
      evaluate({ "client/src/pages/x.tsx": 'const a = "https://picsum.photos/seed/x/1/1";' }, {}, forbidden).failures.length === 1],
    ["the brand cover passes", () =>
      evaluate({ "client/src/pages/x.tsx": 'const a = "/og-cover.png";' }, {}, forbidden).failures.length === 0],
    ["a credited Unsplash image passes", () =>
      evaluate({ "client/src/pages/x.tsx": 'const a = "https://images.unsplash.com/photo-1";' }, {}, forbidden).failures.length === 0],
    ["a Google photo endpoint fails", () =>
      evaluate({ "server/x.ts": 'const a = "https://lh3.googleusercontent.com/p/abc";' }, {}, forbidden).failures.length === 1],
    ["a file within its baseline passes", () =>
      evaluate({ "client/src/pages/x.tsx": 'a("picsum.photos"); b("picsum.photos");' }, { "client/src/pages/x.tsx": 2 }, forbidden).failures.length === 0],
    ["a file above its baseline fails", () =>
      evaluate({ "client/src/pages/x.tsx": 'a("picsum.photos"); b("picsum.photos"); c("picsum.photos");' }, { "client/src/pages/x.tsx": 2 }, forbidden).failures.length === 1],
    ["a shrunk file is reported, not failed", () => {
      const r = evaluate({ "client/src/pages/x.tsx": 'a("picsum.photos");' }, { "client/src/pages/x.tsx": 2 }, forbidden);
      return r.failures.length === 0 && r.shrunk.length === 1;
    }],
    ["a test asserting absence is skipped", () =>
      evaluate({ "client/src/lib/__tests__/x.test.ts": 'assert(!code.includes("picsum.photos"));' }, {}, forbidden).failures.length === 0],
    ["the rule file itself is exempt", () =>
      evaluate({ [RULE_FILE]: '"picsum.photos", "googleusercontent.com"' }, {}, forbidden).failures.length === 0],
    ["a forbidden source in a comment still counts", () =>
      evaluate({ "client/src/pages/x.tsx": "// was picsum.photos before" }, {}, forbidden).failures.length === 1],
    ["the list is parsed out of the rule module", () => {
      const parsed = forbiddenSources('export const FORBIDDEN_SHARE_IMAGE_SOURCES: readonly string[] = [\n  // a note\n  "picsum.photos",\n  "placehold.co",\n];');
      return parsed && parsed.length === 2 && parsed[0] === "picsum.photos";
    }],
    ["an unparseable rule module is a failure, not an empty list", () =>
      forbiddenSources("export const SOMETHING_ELSE = 1;") === null],
  ];
  let ok = true;
  for (const [name, fn] of cases) {
    const pass = !!fn();
    console.log(`${pass ? "PASS" : "FAIL"}  ${name}`);
    if (!pass) ok = false;
  }
  process.exit(ok ? 0 : 1);
}

function main() {
  if (process.argv.includes("--self-test")) return selfTest();

  const rulePath = path.join(ROOT, RULE_FILE);
  if (!fs.existsSync(rulePath)) {
    console.error(`check-share-brand: ${RULE_FILE} is missing - the rule it guards is gone.`);
    process.exit(1);
  }
  const forbidden = forbiddenSources(fs.readFileSync(rulePath, "utf8"));
  if (!forbidden) {
    console.error(`check-share-brand: could not read FORBIDDEN_SHARE_IMAGE_SOURCES from ${RULE_FILE}.`);
    process.exit(1);
  }

  const sources = Object.fromEntries(
    listFiles().map((f) => [path.relative(ROOT, f).split(path.sep).join("/"), fs.readFileSync(f, "utf8")]),
  );

  if (process.argv.includes("--write-baseline")) {
    const baseline = {};
    for (const [rel, src] of Object.entries(sources)) {
      if (rel === RULE_FILE || isTestFile(rel)) continue;
      const n = hits(src, forbidden);
      if (n > 0) baseline[rel] = n;
    }
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(Object.fromEntries(Object.entries(baseline).sort()), null, 2) + "\n");
    console.log(`wrote ${Object.keys(baseline).length} entries to ${path.relative(ROOT, BASELINE_PATH)}`);
    return;
  }

  const baseline = fs.existsSync(BASELINE_PATH) ? JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8")) : {};
  const { failures, shrunk } = evaluate(sources, baseline, forbidden);
  for (const line of shrunk) console.log(`note: ${line}`);
  for (const line of failures) console.error(`FAIL: ${line}`);
  if (failures.length > 0) {
    console.error(
      `\ncheck-share-brand: ${failures.length} failure(s). A share image is the Traveloure mark, ` +
      `a licensed photo with its credit, or nothing (shared/share-brand.ts).`,
    );
    process.exit(1);
  }
  console.log(`check-share-brand: clean (${forbidden.length} forbidden sources, ${Object.keys(baseline).length} baselined file(s)).`);
}

main();
