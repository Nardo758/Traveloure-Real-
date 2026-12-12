import type { BoardVersion, VersionsBoardView } from "@/lib/versions-board";
import type { BoardStop } from "@shared/version-board";
import { formatMoneyCents } from "@/lib/optimization-preview";

/** V35 string list. T6 is deliberately absent: the board never draws a removal line. */
export const V35_TEMPLATES = {
  T1: (stop: string, day: number) => `${stop} moves to Day ${day}.`,
  T2: (stop: string, time: string) => `${stop} moves to ${time}.`,
  T3: (added: string, removed: string) => `${added} is swapped for ${removed}.`,
  T4: (stop: string) => `${stop} is added.`,
  T5: (minutes: number) => `Saves ${minutes} min of travel.`,
  T6: (stop: string) => `${stop} is removed.`,
} as const;

/** V35's page order. T6 is kept in the order for the template contract, never emitted. */
export const V35_DIFF_ORDER = ["T5", "T6", "T3", "T4", "T1", "T2"] as const;

export type V35Difference = { key: (typeof V35_DIFF_ORDER)[number]; line: string };

export function inUseVariantId(view: Pick<VersionsBoardView, "plan">): string | null {
  return view.plan.stops.find((s) => s.sourceVariantId)?.sourceVariantId ?? null;
}

/** In use first, then the run's own order. */
export function versionCards(view: Pick<VersionsBoardView, "versions" | "plan">): BoardVersion[] {
  const inUse = inUseVariantId(view);
  return [...view.versions].sort((a, b) => {
    if (a.variantId === inUse) return -1;
    if (b.variantId === inUse) return 1;
    return 0;
  });
}

export function travelLabel(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function clockLabel(time: string | null | undefined): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(time ?? "");
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const suffix = hour >= 12 ? "pm" : "am";
  const h = hour % 12 || 12;
  return minute ? `${h}:${String(minute).padStart(2, "0")} ${suffix}` : `${h} ${suffix}`;
}

function stopName(stops: readonly BoardStop[], id: string): string | null {
  return stops.find((s) => s.id === id)?.name ?? null;
}

/**
 * V35 difference lines. Fixed templates only. Up to three, ordered T5, T6, T3, T4, T1, T2.
 * T6 is not a board line: a dropped stop that has no paired addition is left out.
 */
export function differenceLines(
  view: Pick<VersionsBoardView, "plan">,
  version: BoardVersion,
): string[] {
  const found: V35Difference[] = [];
  const planById = new Map(view.plan.stops.map((p) => [p.id, p]));
  const versionById = new Map(version.stops.map((s) => [s.id, s]));

  const saved = version.savedMinutes;
  if (saved != null && saved > 0) found.push({ key: "T5", line: V35_TEMPLATES.T5(saved) });

  for (const diff of version.days) {
    const added = diff.added.map((id) => versionById.get(id)).filter((s): s is BoardStop => !!s);
    const dropped = diff.dropped.map((id) => planById.get(id)).filter((s): s is BoardStop => !!s);
    // A paired removal/addition is the swap; one addition alone is an add.
    const swapCount = Math.min(added.length, dropped.length);
    for (let i = 0; i < swapCount; i++) {
      found.push({ key: "T3", line: V35_TEMPLATES.T3(added[i].name, dropped[i].name) });
    }
    for (let i = swapCount; i < added.length; i++) {
      found.push({ key: "T4", line: V35_TEMPLATES.T4(added[i].name) });
    }
    for (const moved of diff.moved) {
      const v = versionById.get(moved.versionStopId);
      const p = planById.get(moved.planItemId);
      if (!v || !p) continue;
      if (v.dayNumber !== p.dayNumber) {
        found.push({ key: "T1", line: V35_TEMPLATES.T1(v.name, v.dayNumber) });
      } else {
        const time = clockLabel(v.startTime);
        if (time && (v.startTime ?? "") !== (p.startTime ?? "")) {
          found.push({ key: "T2", line: V35_TEMPLATES.T2(v.name, time) });
        }
      }
    }
  }

  const rank = new Map(V35_DIFF_ORDER.map((k, i) => [k, i]));
  return found
    .sort((a, b) => (rank.get(a.key) ?? 99) - (rank.get(b.key) ?? 99))
    .slice(0, 3)
    .map((f) => f.line);
}

export type VersionCardModel = {
  version: BoardVersion;
  inUse: boolean;
  stopsLine: string;
  estimateLine: string | null;
  differences: string[];
};

export function versionCardModel(
  view: Pick<VersionsBoardView, "plan" | "versions">,
  version: BoardVersion,
): VersionCardModel {
  const inUse = inUseVariantId(view) === version.variantId;
  const travel = version.travelMinutes;
  const stopsLine = travel != null
    ? `${version.stops.length} stops \u00b7 ${travelLabel(travel)} travel`
    : `${version.stops.length} stops`;

  const planPriced = view.plan.stops.filter((s) => s.priceCents != null);
  const planEstimate = planPriced.length ? planPriced.reduce((n, s) => n + (s.priceCents ?? 0), 0) : null;
  const currency = version.currency || view.plan.stops.find((s) => s.currency)?.currency || "USD";
  const notPriced = version.notPriced ?? Math.max(0, version.stops.length - version.stops.filter((s) => s.priceCents != null).length);
  const notEnough = planEstimate != null && version.estimateCents != null && version.estimateCents >= planEstimate;
  const estimateLine = notEnough
    ? "Not enough price difference"
    : version.estimateCents != null
      ? `Estimate from listed prices \u00b7 ${formatMoneyCents(version.estimateCents, currency)}${notPriced ? ` \u00b7 ${notPriced} not priced` : ""}`
      : null;

  return {
    version,
    inUse,
    stopsLine,
    estimateLine,
    differences: differenceLines(view, version),
  };
}
