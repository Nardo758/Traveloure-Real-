#!/usr/bin/env node
/**
 * Refuses the main-module test that cannot be true on Windows.
 *
 * THE DEFECT THIS EXISTS FOR. Fifteen CLI entry points carried
 *   import.meta.url === `file://${process.argv[1]}`
 * and every one was a SILENT NO-OP on Windows: `process.argv[1]` is a native path
 * (`C:\Users\...`), so the template yields `file://C:\Users\...` while `import.meta.url` holds a
 * real file URL (`file:///C:/Users/...`: three slashes, forward separators, percent-encoded
 * spaces). The comparison was always false, the CLI body never ran, and the process exited 0 with
 * no output. `npm run seed:dev-fixtures` reported success while seeding nothing.
 *
 * The correct test is `isEntryPoint(import.meta.url)` (`server/utils/entry-point.ts`), which
 * compares against `pathToFileURL(process.argv[1]).href`.
 *
 * STATED NEGATIVE SPACE: green here means green within these bounds:
 *   - It is a TEXT scan for the broken comparison's shape. A main-module test written some other
 *     wrong way (string-slicing argv, comparing `__filename`, a hand-rolled URL) is invisible to it.
 *   - It does NOT check that an entry point has a main-module test at all, nor that the CLI body
 *     below one is correct, nor that `isEntryPoint` is imported from the right place.
 *   - It proves nothing about whether a seed, once reached, does the right thing.
 *   - It does not scan `node_modules`, `dist`, or non-TS/JS files.
 *   - It does not scan ITSELF: its `--self-test` fixtures hold the broken shape as data, so the
 *     file carrying the predicate is the one file the predicate cannot be run over. The fixtures
 *     are what prove the predicate instead, and they run in CI immediately before the guard.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["server", "scripts", "shared", "client/src"];
const EXTS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "build", "coverage"]);

/** The broken shape: a file:// template built straight from argv[1], with any spacing. */
const BROKEN = /`file:\/\/\$\{\s*process\.argv\[1\]\s*\}`/;

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (EXTS.has(path.extname(e.name))) out.push(full);
  }
  return out;
}

/** Pure decision, so the self-test can exercise it with no filesystem. */
function offendingLines(source) {
  const out = [];
  source.split(/\r?\n/).forEach((line, i) => {
    // The guard's own documentation quotes the broken shape; a comment is not code.
    const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, "");
    if (BROKEN.test(code)) out.push({ line: i + 1, text: line.trim() });
  });
  return out;
}

function selfTest() {
  const cases = [
    ["the broken comparison fails", "const isMain = import.meta.url === `file://${process.argv[1]}`;", 1],
    ["spacing inside the braces still fails", "if (import.meta.url === `file://${ process.argv[1] }`) {}", 1],
    ["the correct helper passes", "const isMain = isEntryPoint(import.meta.url);", 0],
    ["pathToFileURL written inline passes", "const ok = import.meta.url === pathToFileURL(process.argv[1]).href;", 0],
    ["a line comment quoting the shape passes", "// never write `file://${process.argv[1]}` here", 0],
    ["a block-comment line quoting the shape passes", " * `import.meta.url === `file://${process.argv[1]}`` was the bug", 0],
    ["an unrelated file:// URL passes", 'const u = "file:///tmp/x";', 0],
    ["argv[1] used for something else passes", "const entry = process.argv[1];", 0],
  ];
  let failed = 0;
  for (const [label, src, expected] of cases) {
    const got = offendingLines(src).length;
    const ok = got === expected;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : ` (expected ${expected}, got ${got})`}`);
  }
  if (failed) {
    console.error(`\ncheck-entry-point-guard --self-test: ${failed} fixture(s) failed.`);
    process.exit(1);
  }
  console.log(`\ncheck-entry-point-guard --self-test: ${cases.length}/${cases.length} fixtures pass.`);
  process.exit(0);
}

if (process.argv.includes("--self-test")) selfTest();

const files = [];
for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir), files);

// This file's own fixtures hold the broken shape as data (see the negative space above).
const SELF = path.resolve(__filename);
const scanned = files.filter((f) => path.resolve(f) !== SELF);

const findings = [];
for (const file of scanned) {
  let source;
  try {
    source = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const hit of offendingLines(source)) {
    findings.push(`${path.relative(ROOT, file).replace(/\\/g, "/")}:${hit.line}  ${hit.text}`);
  }
}

if (findings.length) {
  console.error("entry-point guard: this main-module test is always false on Windows, so the CLI body never runs:");
  for (const f of findings) console.error("  " + f);
  console.error("\nUse the shared helper instead:");
  console.error('  import { isEntryPoint } from "../utils/entry-point";');
  console.error("  const isMainModule = isEntryPoint(import.meta.url);");
  process.exit(1);
}

console.log(`entry-point guard: OK: ${scanned.length} file(s) scanned, no argv[1] file:// comparison.`);
