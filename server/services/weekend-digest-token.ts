/**
 * Signed unsubscribe token for the weekend digest (#7).
 *
 * The key is SESSION_SECRET, the same secret the session cookie and the waitlist unsubscribe token use, so there is no
 * new required env var. When it is unset the fallback is a process-lifetime random key, never a fixed literal. The
 * domain string keeps this digest distinct from the other uses of the secret.
 *
 * The token is bound to the account id. It does not expire and carries no email address. It can stop the digest and
 * can never start it. This module imports no database, so it can be tested alone.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DOMAIN = "weekend-digest-unsubscribe:v1";

let fallbackKey: string | null = null;

/** SESSION_SECRET when set; otherwise a process-lifetime random key. Never a literal. */
export function weekendDigestSigningKey(): string {
  const configured = process.env.SESSION_SECRET;
  if (typeof configured === "string" && configured.length > 0) return configured;
  if (!fallbackKey) {
    fallbackKey = randomBytes(32).toString("hex");
    console.warn("[weekend-digest] SESSION_SECRET is unset; unsubscribe tokens will not verify after a restart.");
  }
  return fallbackKey;
}

function digest(userId: string, secret: string): string {
  return createHmac("sha256", secret).update(`${DOMAIN}:${userId}`).digest("hex");
}

export function signWeekendDigestToken(userId: string, secret = weekendDigestSigningKey()): string {
  const id = userId.trim();
  return `${Buffer.from(id, "utf8").toString("base64url")}.${digest(id, secret)}`;
}

/** The account id when the signature matches. A tampered token, a wrong secret or a malformed value returns null. */
export function verifyWeekendDigestToken(token: unknown, secret = weekendDigestSigningKey()): string | null {
  const trimmed = typeof token === "string" ? token.trim() : "";
  const dot = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot === trimmed.length - 1 || trimmed.length > 600) return null;
  let id: string;
  try {
    id = Buffer.from(trimmed.slice(0, dot), "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!id || id !== id.trim()) return null;
  const given = Buffer.from(trimmed.slice(dot + 1), "utf8");
  const expected = Buffer.from(digest(id, secret), "utf8");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return id;
}

/** The address the email's unsubscribe link opens. */
export function weekendDigestUnsubscribePath(userId: string, secret = weekendDigestSigningKey()): string {
  return `/email/weekend-digest/unsubscribe?token=${encodeURIComponent(signWeekendDigestToken(userId, secret))}`;
}
