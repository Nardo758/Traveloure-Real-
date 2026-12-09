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
};
