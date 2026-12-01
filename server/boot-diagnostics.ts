/**
 * Boot diagnostics — installed BEFORE anything that can refuse to start (validate-env, the DB,
 * Stripe, the router). A crash during module evaluation otherwise prints Node's generic dump
 * (all of the server on one minified line), which is unreadable in a deploy log.
 *
 * It prints ONE concise block: error name, message, and at most the first 12 stack lines.
 * It never prints env var values, so a secret cannot leak through a stack.
 */

let installed = false;

function formatBootFatal(err: unknown): string {
  const e = (err ?? {}) as { name?: string; message?: string; stack?: string };
  const name = typeof e.name === "string" && e.name ? e.name : "Error";
  const message = typeof e.message === "string" ? e.message : String(err);
  const stackLines = typeof e.stack === "string" ? e.stack.split("\n") : [];
  // `stack` usually starts with "Name: message", so drop that duplicate header line.
  const frames = stackLines.filter((l) => l.trim() && !l.startsWith(`${name}:`)).slice(0, 12);
  return ["[boot-fatal] startup failed", `  ${name}: ${message}`, ...frames.map((l) => `  ${l}`)].join("\n");
}

export function installBootDiagnostics(): void {
  if (installed) return;
  installed = true;
  process.on("uncaughtException", (err) => {
    try {
      console.error(formatBootFatal(err));
    } catch {
      // never let diagnostics mask the original failure
    }
    process.exit(1);
  });
}

installBootDiagnostics();
