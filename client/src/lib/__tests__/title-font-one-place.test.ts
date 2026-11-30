/**
 * One title stack (ledger `2026-11-30-listing-no-photo`).
 *
 * The app has ONE place that names the title serif: `client/src/lib/title-font.ts`, plus the two CSS tokens that the
 * slip and review surfaces read. Every other file must import the constant. This guard fails when a new
 * `'Fraunces', Georgia, serif` literal (or an inline `fontFamily: "Fraunces, …"`) appears anywhere else, because such a
 * literal silently opts that surface out of the ā ē ī ō ū fallback.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const clientSrc = path.resolve(here, "..", "..");

/** Files allowed to spell the family out. */
const ALLOWED = new Set(["lib/title-font.ts", "index.css", "styles/slip-tokens.css"]);
/** The overlay face must name the real family, and the constant is the one definition. */
const LITERAL = /'Fraunces',\s*Georgia,\s*serif|"Fraunces,\s*serif"|"Fraunces,\s*Georgia,\s*serif"/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|css)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("no file outside the shared constant spells the title serif", () => {
  const offenders = [];
  for (const abs of walk(clientSrc)) {
    const rel = path.relative(clientSrc, abs).replace(/\\/g, "/");
    if (ALLOWED.has(rel) || rel.includes("__tests__")) continue;
    const text = fs.readFileSync(abs, "utf8");
    text.split("\n").forEach((line, i) => {
      if (LITERAL.test(line)) offenders.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], `title serif literals outside lib/title-font.ts: ${offenders.join(", ")}`);
});

test("the plan card title still wears the title font", () => {
  const text = fs.readFileSync(path.join(clientSrc, "components", "plancard", "PlanCardHeader.tsx"), "utf8");
  assert.match(text, /import \{ TITLE_FONT \} from "@\/lib\/title-font";/);
  assert.match(text, /style=\{\{ fontFamily: TITLE_FONT \}\}/);
  assert.doesNotMatch(text, /font-\['Fraunces'/);
});

test("the shared constant is the stack that carries the macron fallback", () => {
  const text = fs.readFileSync(path.join(clientSrc, "lib", "title-font.ts"), "utf8");
  assert.match(text, /export const TITLE_FONT = "'Fraunces Macron', 'Fraunces', Georgia, serif";/);
});

test("both CSS tokens carry the fallback first", () => {
  const slip = fs.readFileSync(path.join(clientSrc, "styles", "slip-tokens.css"), "utf8");
  const index = fs.readFileSync(path.join(clientSrc, "index.css"), "utf8");
  assert.match(slip, /--slip-font-display:\s*"Fraunces Macron",\s*"Fraunces",\s*Georgia,\s*serif;/);
  assert.match(index, /--review-display:\s*"Fraunces Macron",\s*"Fraunces",\s*Georgia,\s*serif;/);
});

test("the overlay face claims exactly the five lowercase macron codepoints", () => {
  const index = fs.readFileSync(path.join(clientSrc, "index.css"), "utf8");
  const face = index.slice(index.indexOf('font-family: "Fraunces Macron"'));
  assert.match(face, /unicode-range:\s*U\+0101,\s*U\+0113,\s*U\+012B,\s*U\+014D,\s*U\+016B;/);
  assert.match(face, /src:\s*url\("\/fonts\/dm-serif-display-latin-ext\.woff2"\)/);
});
