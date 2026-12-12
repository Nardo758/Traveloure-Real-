/**
 * "Was this file run directly, or imported?": ONE implementation, many callers (§18 rule 1).
 *
 * WHY THIS EXISTS, AND WHY THE OBVIOUS SPELLING IS WRONG. Fifteen CLI entry points carried
 * `import.meta.url === `file://${process.argv[1]}`` and every one of them was a SILENT NO-OP on
 * Windows: `process.argv[1]` is a native path (`C:\Users\...`), so the template produced
 * `file://C:\Users\...` while `import.meta.url` is a real file URL (`file:///C:/Users/...`: three
 * slashes, forward separators, percent-encoded spaces). The two never matched, the guard was always
 * false, and the script exited 0 having done nothing. `npm run seed:dev-fixtures` printed no output
 * and reported success while seeding nothing; it was found by a local verification pass noticing the
 * fixtures it claimed to create were absent.
 *
 * It is the same class of defect the `dev-fixtures.seed.ts` header already warned about for
 * `require.main`, one spelling further on: a main-module test that cannot be satisfied is
 * indistinguishable from a script with nothing to do.
 *
 * `pathToFileURL` is the only correct comparison: it does the separator and percent-encoding work
 * that makes a native path into the URL `import.meta.url` actually holds. Node has no built-in
 * "is main" for ESM, which is why this helper exists rather than a one-liner per file.
 *
 * Usage, at the bottom of a CLI entry point:
 *
 *     const isMainModule = isEntryPoint(import.meta.url);
 *     if (isMainModule) { ... }
 *
 * It is named `isEntryPoint` rather than `isMainModule` so it never shadows the `isMainModule`
 * local the callers already declare: each call site changes by exactly one line.
 *
 * STATED LIMIT: it answers "is this module the process entry point", nothing more. Run through a
 * loader that rewrites the entry (a bundler, a test runner that wraps the file) it answers false,
 * which is the safe direction: an imported module must not run its CLI body.
 */
import { pathToFileURL } from "node:url";

export function isEntryPoint(moduleUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return moduleUrl === pathToFileURL(entry).href;
  } catch {
    // An unresolvable entry path is not this module; never run the CLI body on a guess.
    return false;
  }
}
