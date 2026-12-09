/**
 * Market Builder P3 - the enforced copy of the city-feed and content blueprints.
 *
 * The markdown docs remain the human source. This module is imported by stages, gates, prompts and
 * the hook check; the drift test pins the machine-checkable excerpts to the doc.
 */
import { TILE_HOOK_MAX, tileHookProblem } from "./tile-hook";

export const MARKET_BLUEPRINT_VERSION = "2026-12-06.1";

export const CONTENT_SOURCE_TIERS = ["traveloure", "official", "open_data", "partner", "lookup"] as const;
export const CONTENT_FIELDS = {
  place: {
    required: ["placeName", "city", "country", "area", "hook"],
    optional: ["address", "latitude", "longitude", "description", "whyLocalsLoveIt", "hours", "admission", "bestFor", "sourceUrl", "photos", "curatedByExpertId"],
  },
  event: {
    required: ["title", "city", "venue", "startsAt", "area"],
    optional: ["endsAt", "ticketUrl", "blurb", "cardLine", "billedArtists", "organizer", "photos", "venueLat", "venueLng", "venueLocality"],
  },
  area: {
    required: ["name", "slug", "city", "country", "centroid", "radiusKm"],
    optional: ["description", "adjacentKeys", "leadExpertTarget"],
  },
} as const;

export function contentLabel(sourceType: string, author?: string | null): string {
  if (sourceType !== "traveloure") return "";
  return author ? `Curated by ${author}` : "by Traveloure";
}

export function mergeFirstParty(existing: { sourceType: string; value?: unknown } | null, incoming: { sourceType: string; value?: unknown }): { sourceType: string; value?: unknown } {
  if (!existing) return incoming;
  if (incoming.sourceType === "traveloure") return incoming;
  return existing;
}

export function provenanceProblem(row: any): string | null {
  if (!row) return "missing provenance";
  if (!CONTENT_SOURCE_TIERS.includes(row.sourceType)) return "unknown source tier";
  if (row.sourceType === "lookup" && (row.quote || row.licence || row.licenceUrl || row.authoredBy)) return "lookup stores more than a pointer";
  if (row.sourceType === "traveloure" && !row.authoredBy) return "traveloure field has no author";
  if ((row.sourceType === "official" || row.sourceType === "open_data") && row.text && !row.quote) return "required quote missing";
  if ((row.sourceType === "official" || row.sourceType === "open_data") && row.text && row.quote && row.fetchedText && !String(row.fetchedText).includes(String(row.quote))) return "quote not on site";
  if (row.photo && row.sourceType !== "traveloure" && (!row.author || !row.licence)) return "third-party photo missing author or licence";
  if (row.status === "legacy_unknown" && row.newBuilderRow) return "new builder row cannot be legacy_unknown";
  return null;
}


export const CONTAINER_SIZES = {
  A: { columns: 2, rows: 2 },
  S: { columns: 1, rows: 1 },
  W: { columns: 2, rows: 1 },
  F: { columns: 4, rows: 1 },
  P: { columns: 1, rows: 1 },
} as const;

export const GRID_RULES = { columns: 4, gapPx: 14, minRowPx: 272 } as const;

export const DETAILS_ACTION_ORDER = ["add", "ask", "book", "save", "share", "official"] as const;

export const SOURCE_TIERS = ["traveloure", "official", "open_data", "partner", "lookup"] as const;

export const HOOK_RULES = {
  maxChars: TILE_HOOK_MAX,
  asciiOnly: true,
  noDates: true,
  noHours: true,
  noPrices: true,
  noAreaNames: true,
} as const;

export const PHOTO_RULES = {
  thirdPartyRequiresAuthorAndLicence: true,
  rawUrlIsNotCredit: true,
  wikimediaSteps: [960, 1920] as const,
  neverOriginal: true,
  unsplashDownloadLocationStoredUntilPublish: true,
} as const;

export const AREA_RULES = {
  ownDataOnly: true,
  fallbackPrefix: "more-in-",
  fallbackLabel: "More in",
  recruitCoverNeverBorrowed: true,
} as const;

export const EVENT_RULES = {
  cityTimeZone: true,
  pastDropByCityDate: true,
  labels: ["Now until", "Last day today", "Thu, Dec 31", "Dec 20 - Jan 5"] as const,
} as const;

export const BLUEPRINT_RULES = {
  version: MARKET_BLUEPRINT_VERSION,
  containers: CONTAINER_SIZES,
  grid: GRID_RULES,
  hook: HOOK_RULES,
  photo: PHOTO_RULES,
  area: AREA_RULES,
  event: EVENT_RULES,
  details: DETAILS_ACTION_ORDER,
  sourceTiers: SOURCE_TIERS,
} as const;

/** Stable hash of the exported rule object (FNV-1a; no Node crypto, safe on the client). */
export function marketBlueprintHash(): string {
  const text = JSON.stringify(BLUEPRINT_RULES);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function fallbackAreaFor(city: string, label?: string | null): { name: string; slug: string; tagline: string } {
  const name = city.trim() || "Kyoto";
  const slug = `more-in-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;
  const clean = (label ?? "").trim();
  return { name, slug, tagline: clean || `More in ${name}` };
}

export function hookProblem(hook: string, forbiddenNames: readonly string[] = []): string | null {
  return tileHookProblem(hook, { forbiddenNames });
}

const PROMPT_SLICES: Record<string, string> = {
  research: "Prefer official, DMO, government and open-data sources. Never treat a lookup source as publishable content.",
  extract: `Extract only what the fetched page states, with a quote per field. Hooks are at most ${TILE_HOOK_MAX} characters and must not contain links, dates, hours, prices, @ handles or area names.`,
  classify: "Propose an area only for an ambiguous item; a clear OSM or coordinate assignment is final.",
  photo_rank: "Prefer bright warm daylight, people in frame and one clear subject. Put gloomy or empty photos last. Never use an original Wikimedia file; use 960 or 1920 thumbnails.",
  hook_draft: `Write one hook from the item's own approved fields only. Maximum ${TILE_HOOK_MAX} characters, plain ASCII, no dates, hours, prices, links, @ handles or area names.`,
  review: "Flag facts, hooks and provenance that disagree with the source. Do not edit or approve.",
};

export function blueprintPromptSlice(stage: string): string {
  return PROMPT_SLICES[stage] ?? "";
}

export interface BlueprintArtifact {
  kind: string;
  data?: Record<string, any>;
}

export interface BlueprintFailure {
  ruleId: string;
  message: string;
  subjectKey: string | null;
}

export function checkBlueprint(
  artifacts: readonly BlueprintArtifact[],
  gate: string,
  options: { forbiddenNames?: readonly string[] } = {},
): { ok: boolean; failures: BlueprintFailure[] } {
  const failures: BlueprintFailure[] = [];
  for (const artifact of artifacts) {
    const data = artifact.data ?? {};
    const subject = typeof data.id === "string" ? data.id : typeof data.sourceId === "string" ? data.sourceId : null;
    if (gate === "G3" || data.hook) {
      const problem = hookProblem(String(data.hook ?? ""), options.forbiddenNames ?? []);
      if (problem) failures.push({ ruleId: "hook.check", message: problem, subjectKey: subject });
    }
    if ((artifact.kind === "gem" || artifact.kind === "event") && !data.areaName && !data.neighborhood && !data.neighbourhood && !data.areaSlug) {
      failures.push({ ruleId: "area.required", message: "item has no area or fallback", subjectKey: subject });
    }
    if (data.sourceType === "lookup" && (data.description || data.quote || data.imageUrl)) {
      failures.push({ ruleId: "lookup.pointer_only", message: "lookup content may be a pointer only", subjectKey: subject });
    }
    if (data.imageUrl && data.creditRequired !== false && (!data.imageAuthor || !data.imageLicense)) {
      failures.push({ ruleId: "photo.credit", message: "third-party photo needs author and licence", subjectKey: subject });
    }
  }
  return { ok: failures.length === 0, failures };
}
