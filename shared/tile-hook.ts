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
export function tileHookProblem(textValue: string): string | null {
  const raw = typeof textValue === "string" ? textValue : "";
  const value = raw.trim();
  if (!value) return "empty";
  if (value.length > TILE_HOOK_MAX) return `longer than ${TILE_HOOK_MAX} characters`;
  if (/[\r\n]/.test(raw)) return "contains a line break";
  if (/https?/i.test(value) || /www\./i.test(value)) return "contains a link";
  if (value.includes("@")) return "contains an @ handle";
  if (/\d:\d{2}/.test(value)) return "contains a clock time";
  if (/[$€£¥]\s*\d/.test(value)) return "contains a price";
  return null;
}
