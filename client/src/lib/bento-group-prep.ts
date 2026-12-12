/**
 * The ONE preparation step for an area's bento (batch 4): which tiles it has, in which order, and
 * the header it shows. `layoutBento` then packs those items into A/S/W/F placements.
 *
 * Extracted from `pages/discover-location.tsx` so the page can prepare EVERY area before it
 * renders any of them — that is what lets photo dedupe run across the whole page rather than
 * inside one section.
 */
import type { FeedItem } from "./feed-stream";
import { neighbourhoodIsUnstocked, neighbourhoodSectionNeedsWantedTile } from "./feed-stream";
import { buildBentoTiles } from "./bento-spans";
import { fallbackAreaFor } from "./feed-area";
import type { BentoPlacement } from "./bento-spans";

export interface BentoTileInput {
  item: FeedItem;
  readyMade: boolean;
  hasPhoto: boolean;
}

export interface BentoGroupPrep {
  areaName: string;
  areaTitle: string;
  areaSlug: string;
  /** Ordered tiles; the first one is what `layoutBento` treats as the anchor slot. */
  layoutItems: BentoTileInput[];
}

/** A prepared group plus its packed placements (the page packs every area before it renders). */
export interface BentoGroupModel extends BentoGroupPrep {
  placements: BentoPlacement<FeedItem>[];
}

function isExpertTile(tile: BentoTileInput): boolean {
  return tile.item.kind === "expert" || tile.item.kind === "lead-expert";
}

/**
 * A neighbourhood with nothing of its own is not a section at all; a section whose area name is the
 * city is the city-feed intro and is not rendered as an area. Both return null.
 */
export function prepareBentoGroup(
  taggedRun: { item: FeedItem; order: number }[],
  neighbourhood: any | null,
  city: string,
  floatAnchor: boolean = true,
): BentoGroupPrep | null {
  const fallbackSlug = fallbackAreaFor(city).slug;
  if (neighbourhood && neighbourhoodIsUnstocked(neighbourhood) && neighbourhood.slug !== fallbackSlug) return null;
  const runItems = taggedRun.map((entry) => entry.item);
  const needsWanted = neighbourhoodSectionNeedsWantedTile(neighbourhood, runItems);
  // A no-expert section gets its own recruit anchor (no item) and keeps every organic item as a
  // normal tile. An expert section keeps the existing hero rule unchanged.
  const hasExpert = taggedRun.some(
    ({ item }) => item.kind === "expert" || item.kind === "lead-expert",
  );
  const placed = hasExpert
    ? buildBentoTiles(needsWanted ? [] : taggedRun, needsWanted || floatAnchor, neighbourhood, city)
    : buildBentoTiles(taggedRun, false, neighbourhood, city);
  if (placed.length === 0) return null;

  const areaName: string = neighbourhood?.name ?? neighbourhood?.neighborhood_name ?? city;
  const areaSlug = String(neighbourhood?.slug ?? neighbourhood?.id ?? "");
  if (areaName === city && areaSlug !== fallbackSlug) return null;
  // A description is never a headline (item 16): only a short, single-phrase tagline stands in.
  const candidate = String(neighbourhood?.tagline ?? neighbourhood?.description ?? "").trim().replace(/\.$/, "");
  const forbiddenNote = /SEED_DATA|placeholder|\u26A0|confirm centroid/i.test(candidate);
  const rawAreaTitle = !forbiddenNote && candidate && candidate.length <= 44 && !/\u2014[:;(]/.test(candidate) ? candidate : areaName;
  const areaTitle = String(rawAreaTitle);

  const tiles: BentoTileInput[] = placed.map((tile) => ({
    item: tile.item,
    readyMade: tile.item.kind === "package",
    hasPhoto: Boolean((tile.item.data as any)?.imageUrl || (tile.item.data as any)?.imagePath),
  }));
  if (!hasExpert) {
    // The anchor is a placement, not a feed item: it has no item, so no place is consumed.
    return {
      areaName,
      areaTitle,
      areaSlug,
      layoutItems: [{ item: null as any, readyMade: false, hasPhoto: false }, ...tiles],
    };
  }
  // The lead expert heads the grid when the section has one; every other tile keeps its run order.
  const expertItem = tiles.find(isExpertTile);
  if (!expertItem) return { areaName, areaTitle, areaSlug, layoutItems: tiles };
  const rest = tiles.filter((tile) => tile !== expertItem);
  // The slots beside the lead take the non-expert items first. Any other expert always shows, and
  // comes last, as the compact expert card.
  const layoutItems = [expertItem, ...rest.filter((tile) => !isExpertTile(tile)), ...rest.filter(isExpertTile)];

  return { areaName, areaTitle, areaSlug, layoutItems };
}

/**
 * ONE expert per feed section. A section keeps its lead; every other expert moves to the next
 * section that has none (searching on from its own section, then round from the top) and becomes
 * that section's expert tile, taking the place of the recruit ad. With no such section the expert
 * is left out of the feed: they are still on the Experts page.
 *
 * The Experts chip is a deliberate search for experts, so the page does not call this under it.
 */
export function oneExpertPerSection<T extends BentoGroupPrep>(preps: readonly (T | null)[]): (T | null)[] {
  const out = preps.map((prep) => (prep ? { ...prep, layoutItems: [...prep.layoutItems] } : null));
  const hasExpert = (prep: T) => prep.layoutItems.some((tile) => tile.item && isExpertTile(tile));
  const pending: { from: number; tile: BentoTileInput }[] = [];
  out.forEach((prep, index) => {
    if (!prep) return;
    const experts = prep.layoutItems.filter((tile) => tile.item && isExpertTile(tile));
    const extras = experts.slice(1);
    if (extras.length === 0) return;
    prep.layoutItems = prep.layoutItems.filter((tile) => !extras.includes(tile));
    extras.forEach((tile) => pending.push({ from: index, tile }));
  });
  for (const { from, tile } of pending) {
    const indexes = out.map((_, i) => i);
    const order = indexes.filter((i) => i > from).concat(indexes.filter((i) => i < from));
    const target = order.map((i) => out[i]).find((prep): prep is T => !!prep && !hasExpert(prep));
    if (!target) continue;
    // A section with no expert heads its grid with an item-less recruit placement: the expert takes it.
    const rest = target.layoutItems.filter((entry) => entry.item);
    target.layoutItems = [tile, ...rest];
  }
  return out;
}

/**
 * The feed leads with the first expert in its list, so the list needs one order that does not
 * depend on how it arrived: by id, with id-less rows last in their given order.
 */
export function stableExpertOrder<T extends { id?: unknown }>(experts: readonly T[]): T[] {
  const key = (e: T) => (e?.id == null ? null : String(e.id));
  return experts
    .map((expert, index) => ({ expert, index, id: key(expert) }))
    .sort((a, b) => {
      if (a.id === null || b.id === null) return a.id === b.id ? a.index - b.index : a.id === null ? 1 : -1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : a.index - b.index;
    })
    .map((entry) => entry.expert);
}
