/**
 * The stable key for a tile's authored hook, and the one validation rule every hook passes.
 *
 * The key must be identical on a fresh local database and on production for seeded content, so
 * gems, events and offering types are keyed by their names/source ids, never by a row id.
 */

export const TILE_HOOK_MAX = 90;

export function tileHookSlug(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stableId(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const id = text(value);
  return id || null;
}

export function tileHookKey(item: { kind?: string | null; data?: any } | null | undefined): string | null {
  if (!item || typeof item !== "object") return null;
  const kind = text(item.kind);
  const data = item.data && typeof item.data === "object" ? item.data : {};

  switch (kind) {
    case "gem":
    case "loose-gem": {
      const city = tileHookSlug(data.city);
      const place = tileHookSlug(data.placeName);
      return city && place ? `gem:${city}:${place}` : null;
    }
    case "event": {
      const sourceId = text(data.sourceId);
      return sourceId ? `event:${sourceId}` : null;
    }
    case "offering":
    case "offering-type": {
      const offeringTypeKey = text(data.offeringTypeKey ?? data.offering_type_key);
      return offeringTypeKey ? `offering:${offeringTypeKey}` : null;
    }
    case "vendor-service": {
      const id = stableId(data.id);
      return id ? `service:${id}` : null;
    }
    case "package": {
      const id = stableId(data.id);
      return id ? `package:${id}` : null;
    }
    case "expert":
    case "lead-expert": {
      const id = stableId(data.id);
      return id ? `expert:${id}` : null;
    }
    default:
      return null;
  }
}

/** A reason the hook may not be used, or null when it is acceptable. */
export function tileHookProblem(textValue: string, options: { forbiddenNames?: readonly string[] } = {}): string | null {
  const raw = typeof textValue === "string" ? textValue : "";
  const value = raw.trim();
  if (!value) return "empty";
  if (value.length > TILE_HOOK_MAX) return `longer than ${TILE_HOOK_MAX} characters`;
  if (/[\r\n]/.test(raw)) return "contains a line break";
  if (/[^\x20-\x7E]/.test(value)) return "contains a non-ASCII character";
  if (/https?/i.test(value) || /www\./i.test(value)) return "contains a link";
  if (value.includes("@")) return "contains an @ handle";
  if (/\d:\d{2}/.test(value) || /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)\b/i.test(value) || /\bopen until\b/i.test(value)) return "contains an hour";
  if (/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/i.test(value)) return "contains a date";
  if (/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day|sday|nesday|rsday|urday)?\b/i.test(value)) return "contains a date";
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(value) || /\b(?:19|20)\d{2}\b/.test(value)) return "contains a date";
  if (/\b\d{1,2}(?:st|nd|rd|th)\b/i.test(value)) return "contains a date";
  if (/[$€£¥]\s*\d/.test(value) || /\b(?:yen|usd|eur|free entry)\b/i.test(value)) return "contains a price";
  for (const name of options.forbiddenNames ?? []) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(value)) return `names the area ${trimmed}`;
  }
  return null;
}
