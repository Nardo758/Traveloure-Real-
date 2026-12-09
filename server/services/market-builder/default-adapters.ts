/** Real adapter defaults for stage handlers. Tests replace these via runOneStep deps.adapters. */
import { callStage } from "../ai-gateway";
import { extractMarketGeography, extractNeighborhoods } from "../market-extract.service";
import { matchCentroid } from "../neighborhood-centroid-osm";
import type { StageAdapters } from "./stages";

export const defaultStageAdapters: StageAdapters = {
  geo: {
    extractMarketGeography: (bbox: any, fetchImpl?: any) => extractMarketGeography(bbox, fetchImpl),
    extractNeighborhoods: (bbox: any, fetchImpl?: any) => extractNeighborhoods(bbox, fetchImpl),
    matchCentroid: (point: any, centroids: any) => matchCentroid(point, centroids),
    regeocode: async (city, country) => {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}`;
      const response = await fetch(url, { headers: { "user-agent": "TraveloureMarketBuilder/1.0" } });
      if (!response.ok) return { lat: null, lng: null };
      const rows: any = await response.json();
      return { lat: Number(rows?.[0]?.lat) || null, lng: Number(rows?.[0]?.lon) || null };
    },
  },
  research: {
    suggestSources: async (build) => {
      const result = await callStage({
        stage: "research",
        system: "Return source suggestions as strict JSON.",
        user: JSON.stringify({ city: build.city, country: build.country }),
        buildId: build.id,
      });
      try { return JSON.parse(result.text); } catch { return []; }
    },
  },
  fetch: {
    crawlDmoSource: async (url) => {
      const response = await fetch(url, { headers: { "user-agent": "TraveloureMarketBuilder/1.0" } });
      if (!response.ok) throw new Error(`dmo_fetch_${response.status}`);
      return { url, text: await response.text() };
    },
  },
  extract: {
    extractFields: async (page, fieldMap) => {
      const result = await callStage({
        stage: "extract",
        system: "Extract fields with a quote per field as strict JSON.",
        user: JSON.stringify({ page: page.text, fieldMap }),
        buildId: page.buildId,
      });
      try { return JSON.parse(result.text); } catch { return {}; }
    },
  },
  photo: {
    searchUnsplash: async () => { throw new Error("unsplash_not_configured"); },
    searchCommons: async () => { throw new Error("commons_not_configured"); },
    commonsImageInfo: async () => { throw new Error("commons_adapter_not_wired"); },
    rank: async (candidates) => candidates,
  },
};
