/** P5b S1-S3 stage handlers. They call only ctx.adapters; no direct network imports. */
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { marketBuildArtifacts } from "@shared/schema";
import { registerStage } from "./stages";
import { buildAreaArtifacts } from "./s1-area";
import { admitSuggestions } from "./s2-sources";
import { groundedField, NOT_ON_SITE, prepareEvents } from "./s3-extract";
import { assignArea } from "./s4-area";
import { assertGateApproved } from "./gates";
import { selectPhotos, photoProblem, heuristicRank } from "./s5-photos";

const FIELD_MAP = { name: "placeName", city: "city", hours: "hours", description: "description" };

registerStage({
  stage: "area",
  plan: async () => ["areas"],
  run: async (build, chunkKey, ctx) => {
    const a = ctx!.adapters.geo;
    const bbox = await a.extractMarketGeography(build.city, build.country);
    const centroids = await a.extractNeighborhoods(build.city, build.country);
    const distance = (x: any, y: any) => Math.hypot(x.lat - y.lat, x.lng - y.lng) * 111;
    return buildAreaArtifacts(bbox?.points ?? [], centroids ?? [], distance).map((artifact) => ({
      chunkKey,
      subjectKey: String(artifact.data.entityId ?? "area"),
      data: artifact.data,
      authoredBy: "open_data:s1",
    }));
  },
});

registerStage({
  stage: "source",
  plan: async () => ["sources"],
  run: async (build, chunkKey, ctx) => {
    const suggestions = await ctx!.adapters.research.suggestSources(build);
    const { admitted } = admitSuggestions(suggestions ?? []);
    return admitted.map((s, i) => ({
      chunkKey,
      subjectKey: `source-${i}`,
      data: { url: s.url, sourceType: s.sourceType, approvedForCrawl: true, odpt: "not_configured" },
      authoredBy: `ai:research:${s.sourceType}`,
    }));
  },
});

registerStage({
  stage: "extract",
  plan: async () => ["extract"],
  run: async (build, chunkKey, ctx) => {
    const sources = await db.select().from(marketBuildArtifacts)
      .where(and(eq(marketBuildArtifacts.buildId, build.id), eq(marketBuildArtifacts.stage, "source")));
    const out: Array<{ chunkKey: string; subjectKey: string; data: Record<string, unknown>; authoredBy: string }> = [];
    for (const source of sources) {
      const data: any = source.data;
      if (!data?.approvedForCrawl || !data?.url) continue;
      const page = await ctx!.adapters.fetch.crawlDmoSource(data.url);
      const extracted = await ctx!.adapters.extract.extractFields({ ...page, buildId: build.id }, FIELD_MAP);
      for (const [field, value] of Object.entries(extracted ?? {})) {
        const raw: any = value;
        const quote = typeof raw === "string" ? raw : raw?.quote;
        const fieldValue = typeof raw === "string" ? raw : raw?.value;
        const grounded = groundedField(String(fieldValue ?? ""), quote, page.text ?? "");
        out.push({
          chunkKey,
          subjectKey: `${source.id}:${field}`,
          authoredBy: "ai:extract",
          data: {
            field,
            value: grounded === NOT_ON_SITE ? NOT_ON_SITE : fieldValue,
            provenance: [{
              source_type: data.sourceType,
              source_id: source.id,
              source_url: data.url,
              licence: null,
              quote: quote ?? null,
              fetched_at: ctx!.now().toISOString(),
            }],
          },
        });
      }
      if (Array.isArray((extracted as any)?.events)) {
        const kept = await prepareEvents((extracted as any).events, build.marketSlug, ctx!.now());
        for (const event of kept) {
          out.push({
            chunkKey,
            subjectKey: `${source.id}:event:${event.id}`,
            authoredBy: "ai:extract",
            data: {
              kind: "event",
              id: event.id,
              startsAt: event.startsAt,
              endsAt: event.endsAt,
              firstDate: event.firstDate,
              lastDate: event.lastDate,
              provenance: [{ source_type: data.sourceType, source_id: source.id, source_url: data.url, licence: null, quote: null, fetched_at: ctx!.now().toISOString() }],
            },
          });
        }
      }
    }
    return out;
  },
});

registerStage({
  stage: "assign",
  plan: async () => ["assign"],
  run: async (build, chunkKey, ctx) => {
    const rows = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    const areaRows = rows.filter((r) => r.stage === "area" && (r.data as any)?.lat != null);
    const centroids = areaRows.map((r) => ({ slug: String((r.data as any).areaSlug), lat: Number((r.data as any).lat), lng: Number((r.data as any).lng), radiusKm: Number((r.data as any).radiusKm ?? 1.5) }));
    const items = rows.filter((r) => r.stage === "extract" && ((r.data as any)?.coords || (r.data as any)?.kind === "place" || (r.data as any)?.kind === "event"));
    const targets = items.length > 0 ? items : [null];
    const out: Array<{ chunkKey: string; subjectKey: string; data: Record<string, unknown>; authoredBy: string }> = [];
    for (const item of targets) {
      const source = (item?.data as any)?.coords ?? null;
      const coords = source ?? await ctx!.adapters.geo.regeocode(build.city, build.country);
      const result = assignArea(coords, centroids, build.marketSlug, source ? "source" : "geocode");
      out.push({ chunkKey, subjectKey: item ? `assign:${item.id}` : "area-assignment", authoredBy: "open_data:s4", data: result });
    }
    return out;
  },
});

registerStage({
  stage: "hooks",
  plan: async () => ["hooks"],
  run: async (build) => {
    await assertGateApproved(build.id, "G1");
    return [];
  },
});


registerStage({
  stage: "photos",
  plan: async () => ["photos"],
  run: async (build, chunkKey, ctx) => {
    const unsplash = await ctx!.adapters.photo.searchUnsplash(build.city).catch(() => []);
    const commons = await ctx!.adapters.photo.searchCommons(build.city).catch(() => []);
    const raw = [...unsplash, ...commons];
    let ranked: any[];
    try { ranked = await ctx!.adapters.photo.rank(raw); } catch { ranked = heuristicRank(raw, [build.city]); }
    const selected = selectPhotos(ranked, "tile");
    const feedUrls = new Set(selected.map((p) => p.url));
    const out: any[] = selected.map((photo, i) => ({ chunkKey, subjectKey: `photo-${i}`, authoredBy: "open_data:s5", data: { kind: "photo_candidate", ...photo } }));
    const areas = await db.select().from(marketBuildArtifacts).where(and(eq(marketBuildArtifacts.buildId, build.id), eq(marketBuildArtifacts.stage, "area")));
    areas.forEach((area, i) => {
      const cover = ranked.find((p) => !photoProblem(p) && !feedUrls.has(p.url));
      if (cover) {
        feedUrls.add(cover.url);
        out.push({ chunkKey, subjectKey: `cover-${i}`, authoredBy: "open_data:s5", data: { kind: "area_cover_candidate", areaSlug: (area.data as any).areaSlug, ...selectPhotos([cover], "wide")[0] } });
      }
    });
    return out;
  },
});
