/**
 * The main-module test, and the Windows defect it replaces.
 *
 * Fifteen CLI entry points compared `import.meta.url` to `` `file://${process.argv[1]}` ``. On
 * Windows `process.argv[1]` is a native path, so that template yields `file://C:\Users\...` while
 * `import.meta.url` holds `file:///C:/Users/...`: always false, CLI body never runs, exit 0 with no
 * output. E1 is the proof that the broken spelling cannot match a real entry path; the rest pin the
 * helper that replaced it.
 *
 * Run: npx tsx --test server/__tests__/entry-point.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { isEntryPoint } from "../utils/entry-point";

const ROOT = resolve(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** Comment and blank lines stripped: assertions about code must not match the prose describing it. */
function codeOf(path: string): string {
  return read(path)
    .split(/\r?\n/)
    .filter((l) => {
      const t = l.trim();
      return t && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");
}

const WINDOWS_ENTRY = "C:\\Users\\Someone's Computer\\app\\server\\seeds\\dev-fixtures.seed.ts";
const POSIX_ENTRY = "/home/runner/app/server/seeds/dev-fixtures.seed.ts";

/**
 * The file URL Windows gives a native Windows path. `pathToFileURL` reads a path by the platform it
 * runs on, so on Linux it treats `C:\\...` as a relative file name; off Windows the URL is spelled out
 * the way Windows writes it (three slashes, forward separators, percent-encoded segments).
 */
function windowsFileUrl(winPath: string): string {
  if (process.platform === "win32") return pathToFileURL(winPath).href;
  const [drive, ...rest] = winPath.split("\\");
  return `file:///${drive}/${rest.map((seg) => encodeURIComponent(seg)).join("/")}`;
}

test("E1 the old spelling could never match a Windows entry path", () => {
  const url = windowsFileUrl(WINDOWS_ENTRY);
  const broken = `file://${WINDOWS_ENTRY}`;
  assert.notEqual(broken, url, "this inequality IS the defect: the guard was always false");
  // And it is specifically the separators and the encoding that differ.
  assert.match(url, /^file:\/\/\/C:\//, "a real file URL has three slashes and forward separators");
  assert.ok(url.includes("%20"), "and percent-encodes the space the native path carries raw");
});

test("E2 the helper matches when the module IS the entry point, on either platform shape", () => {
  for (const entry of [WINDOWS_ENTRY, POSIX_ENTRY]) {
    const argv = process.argv;
    try {
      process.argv = [argv[0]!, entry];
      assert.equal(isEntryPoint(pathToFileURL(entry).href), true, `should match for ${entry}`);
    } finally {
      process.argv = argv;
    }
  }
});

test("E3 it does not match when the module was imported, not run", () => {
  const argv = process.argv;
  try {
    process.argv = [argv[0]!, POSIX_ENTRY];
    const other = pathToFileURL("/home/runner/app/server/seeds/other.seed.ts").href;
    assert.equal(isEntryPoint(other), false);
  } finally {
    process.argv = argv;
  }
});

test("E4 a missing entry is answered false, never run on a guess", () => {
  const argv = process.argv;
  try {
    process.argv = [argv[0]!];
    assert.equal(isEntryPoint("file:///anything"), false);
  } finally {
    process.argv = argv;
  }
});

test("E5 no CLI entry point carries the broken comparison any more", () => {
  const files = [
    "server/seeds/dev-fixtures.seed.ts",
    "server/seeds/earn-demo.seed.ts",
    "server/seeds/landing-hero-demo.seed.ts",
    "server/seeds/city-events.manual.ts",
    "server/migrations/run-eso-backfill.ts",
  ];
  for (const f of files) {
    const code = codeOf(f);
    assert.doesNotMatch(code, /`file:\/\/\$\{process\.argv\[1\]\}`/, `${f} still builds the URL by hand`);
    assert.match(code, /isEntryPoint\(import\.meta\.url\)/, `${f} should call the shared helper`);
  }
});

test("E6 the three npm seed scripts point at files that now guard correctly", () => {
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  for (const script of ["seed:dev-fixtures", "seed:earn-demo", "seed:landing-hero"]) {
    const cmd = pkg.scripts[script];
    assert.ok(cmd, `${script} should exist`);
    const file = cmd.split(/\s+/).find((t) => t.endsWith(".ts"));
    assert.ok(file, `${script} should name a .ts entry point`);
    assert.match(codeOf(file!), /isEntryPoint\(import\.meta\.url\)/, `${file} must guard with the helper`);
  }
});
