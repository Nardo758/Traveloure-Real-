/**
 * Weekend digest (#7, part 2): the client's pure rules and its calls to the four routes.
 *
 * The setting belongs to the signed-in account (GET and PATCH /api/me/weekend-digest). The unsubscribe page is
 * signed out and addressed by the token from the email; its GET changes nothing and its POST stops the digest.
 * The token is never logged and never shown.
 */
import { digestMarket, digestShortDate, type DigestOptInSource } from "@shared/weekend-digest";

export const WEEKEND_DIGEST_ROUTE = "/api/me/weekend-digest";
export const WEEKEND_DIGEST_UNSUBSCRIBE_ROUTE = "/api/weekend-digest/unsubscribe";
export const WEEKEND_DIGEST_UNSUBSCRIBE_PAGE = "/email/weekend-digest/unsubscribe";

/** What GET and PATCH /api/me/weekend-digest answer. */
export interface WeekendDigestState {
  enabled: boolean;
  marketKey: string | null;
  cityName: string | null;
  emailVerified: boolean;
  sentTo: string;
  nextSendDate: string | null;
  cities: { marketKey: string; cityName: string }[];
}

export interface WeekendDigestPatch {
  enabled: boolean;
  marketKey?: string;
  source?: DigestOptInSource;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** The market key for a feed city ("Kyoto", "kyoto"), or null when it is not a city the digest covers. */
export function digestMarketKeyForCity(city: string | null | undefined): string | null {
  return digestMarket((city ?? "").trim().toLowerCase())?.marketKey ?? null;
}

/** The city the card's picker starts on: the saved one, else the first city on the list. */
export function digestCardCity(state: Pick<WeekendDigestState, "marketKey" | "cities">, picked: string | null): string | null {
  const keys = state.cities.map((c) => c.marketKey);
  if (picked && keys.includes(picked)) return picked;
  if (state.marketKey && keys.includes(state.marketKey)) return state.marketKey;
  return keys[0] ?? null;
}

/** "Thu, Dec 17" for the saved line, or null when no date is known. */
export function digestSavedDate(nextSendDate: string | null | undefined): string | null {
  return nextSendDate && /^\d{4}-\d{2}-\d{2}$/.test(nextSendDate) ? digestShortDate(nextSendDate) : null;
}

// ---- The feed prompt ----

const DISMISS_PREFIX = "weekend-digest-prompt-dismissed:";

type Store = Pick<Storage, "getItem" | "setItem">;

function store(): Store | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Dismissed on this device for this city. A store that is absent or throws reads as not dismissed. */
export function digestPromptDismissed(marketKey: string, s: Store | null = store()): boolean {
  try {
    return s?.getItem(`${DISMISS_PREFIX}${marketKey}`) === "1";
  } catch {
    return false;
  }
}

export function dismissDigestPrompt(marketKey: string, s: Store | null = store()): void {
  try {
    s?.setItem(`${DISMISS_PREFIX}${marketKey}`, "1");
  } catch {
    // Nothing to do: the prompt shows once more.
  }
}

/**
 * The prompt shows only to a signed-in traveler with a verified address who has the digest off, on the feed of a
 * city the digest covers, and who has not dismissed it for that city on this device. A setting that has not been
 * read yet is not "off": nothing shows.
 */
export function shouldShowDigestPrompt(input: {
  signedIn: boolean;
  state: WeekendDigestState | null | undefined;
  marketKey: string | null;
  dismissed: boolean;
}): boolean {
  if (!input.signedIn || !input.state || !input.marketKey || input.dismissed) return false;
  return input.state.emailVerified && !input.state.enabled;
}

// ---- The setting ----

export type SaveDigestOutcome = { ok: true; state: WeekendDigestState } | { ok: false; message: string | null };

/** One PATCH. A refusal carries the server's own sentence; any other failure carries none. */
export async function saveWeekendDigest(patch: WeekendDigestPatch, fetcher: Fetcher): Promise<SaveDigestOutcome> {
  try {
    const res = await fetcher(WEEKEND_DIGEST_ROUTE, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => null)) as (Partial<WeekendDigestState> & { message?: unknown }) | null;
    if (!res.ok) return { ok: false, message: (res.status === 400 || res.status === 409) && typeof data?.message === "string" ? data.message : null };
    if (!data || typeof data.enabled !== "boolean" || !Array.isArray(data.cities)) return { ok: false, message: null };
    return { ok: true, state: data as WeekendDigestState };
  } catch {
    return { ok: false, message: null };
  }
}

// ---- The unsubscribe page ----

export type DigestUnsubscribeState =
  | { kind: "loading" }
  | { kind: "confirm"; cityName: string | null; marketKey: string | null; maskedEmail: string; posting: boolean }
  | { kind: "done"; cityName: string | null; marketKey: string | null }
  | { kind: "already"; cityName: string | null; marketKey: string | null }
  | { kind: "invalid" }
  | { kind: "error"; step: "load" | "stop" };

/** The token from the query string, or null when absent or blank. */
export function digestTokenFromSearch(search: string): string | null {
  const token = new URLSearchParams(search).get("token");
  return token && token.trim() !== "" ? token : null;
}

function viewOf(data: unknown, step: "load" | "stop"): DigestUnsubscribeState {
  const d = (data ?? {}) as { status?: unknown; cityName?: unknown; marketKey?: unknown; maskedEmail?: unknown };
  const cityName = typeof d.cityName === "string" && d.cityName.trim() !== "" ? d.cityName : null;
  const marketKey = typeof d.marketKey === "string" && d.marketKey.trim() !== "" ? d.marketKey : null;
  if (d.status === "already") return { kind: "already", cityName, marketKey };
  if (d.status === "done") return { kind: "done", cityName, marketKey };
  // "subscribed" is an answer to the read only. A stop that answers it did not stop anything.
  if (d.status === "subscribed" && step === "load") {
    return { kind: "confirm", cityName, marketKey, maskedEmail: typeof d.maskedEmail === "string" ? d.maskedEmail : "", posting: false };
  }
  return { kind: "error", step };
}

/** The read. A GET only: it never stops anything. 400 is a link that does not work. */
export async function loadDigestUnsubscribe(token: string | null, fetcher: Fetcher): Promise<DigestUnsubscribeState> {
  if (!token) return { kind: "invalid" };
  try {
    const res = await fetcher(`${WEEKEND_DIGEST_UNSUBSCRIBE_ROUTE}?token=${encodeURIComponent(token)}`, { method: "GET" });
    if (res.status === 400) return { kind: "invalid" };
    if (!res.ok) return { kind: "error", step: "load" };
    return viewOf(await res.json().catch(() => null), "load");
  } catch {
    return { kind: "error", step: "load" };
  }
}

/** The stop: one POST whose body is exactly `{ token }`. */
export async function stopDigestByToken(token: string, fetcher: Fetcher): Promise<DigestUnsubscribeState> {
  try {
    const res = await fetcher(WEEKEND_DIGEST_UNSUBSCRIBE_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (res.status === 400) return { kind: "invalid" };
    if (!res.ok) return { kind: "error", step: "stop" };
    return viewOf(await res.json().catch(() => null), "stop");
  } catch {
    return { kind: "error", step: "stop" };
  }
}

/** One call at a time: a second call while the first is in flight is dropped (a double press is one POST). */
export function digestSingleFlight<T>(fn: () => Promise<T>): () => Promise<T | undefined> {
  let busy = false;
  return async () => {
    if (busy) return undefined;
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  };
}
