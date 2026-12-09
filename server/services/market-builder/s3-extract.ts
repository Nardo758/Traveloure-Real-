/** P5 S3 pure extract helpers: quote grounding, provenance, event dating, idempotent subject keys. */
import { filterPastEventsForCity } from "../city-events.service";
import { localDate } from "@shared/city-events";
import { db } from "../../db";
import { marketProfiles } from "@shared/schema";
import { eq } from "drizzle-orm";

export async function prepareEvents(events: readonly any[], marketKey: string, now: Date = new Date()): Promise<any[]> {
  const [profile] = await db.select({ zone: marketProfiles.timeZone }).from(marketProfiles).where(eq(marketProfiles.marketSlug, marketKey)).limit(1);
  const zone = profile?.zone;
  if (!zone) throw new Error("missing_time_zone");
  const dated = events.map((e) => ({ ...e, lastDate: localDate(new Date(e.endsAt ?? e.startsAt), zone), firstDate: localDate(new Date(e.startsAt), zone) }));
  return filterPastEventsForCity(dated, localDate(now, zone));
}

export const NOT_ON_SITE = "NOT ON SITE";

export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function groundedField(field: string, quote: string | null | undefined, fetchedText: string): string {
  if (!quote) return NOT_ON_SITE;
  return normalizeText(fetchedText).includes(normalizeText(quote)) ? field : NOT_ON_SITE;
}

export function fieldProvenance(input: { entityType: string; entityId: string; fieldName: string; quote: string; sourceType: string; sourceUrl?: string | null; buildId?: string | null }) {
  return {
    entityType: input.entityType,
    entityId: input.entityId,
    fieldName: input.fieldName,
    sourceType: input.sourceType,
    sourceUrl: input.sourceUrl ?? null,
    quote: input.quote,
    status: "current" as const,
    buildId: input.buildId ?? null,
  };
}

export function dropPastEvents<T extends { lastDate?: string; endDate?: string; date?: string }>(events: readonly T[], todayIso: string): T[] {
  return filterPastEventsForCity(events as any, todayIso) as T[];
}

export function extractSubjectKey(entityId: string, fieldName: string): string {
  return `${entityId}:${fieldName}`;
}
