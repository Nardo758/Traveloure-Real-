/**
 * Market Builder P4 - the only stage registry. P4 registers the test-only noop stage and nothing
 * else; later phases add typed handlers. Production refuses the noop stage.
 */
import type { MarketBuild } from "@shared/schema";
import { callStage } from "../ai-gateway";

export interface StageArtifact {
  chunkKey: string;
  data: Record<string, unknown>;
  authoredBy: string;
}

export interface StageAdapters {
  geo: { extractMarketGeography: (...args: any[]) => any; extractNeighborhoods: (...args: any[]) => any; matchCentroid: (...args: any[]) => any; regeocode: (city: string, country: string) => Promise<{ lat: number | null; lng: number | null }> };
  research: { suggestSources: (build: MarketBuild) => Promise<any> };
  fetch: { crawlDmoSource: (url: string) => Promise<any> };
  extract: { extractFields: (page: any, fieldMap: any) => Promise<any> };
  photo: { searchUnsplash: (query: string) => Promise<any[]>; searchCommons: (query: string) => Promise<any[]>; commonsImageInfo: (title: string) => Promise<any[]>; rank: (candidates: any[]) => Promise<any[]> };
}

export interface StageContext {
  stepId: string;
  now: () => Date;
  gateway: typeof callStage;
  adapters: StageAdapters;
}

export interface StageHandler {
  stage: string;
  plan(build: MarketBuild): Promise<string[]>;
  run(build: MarketBuild, chunkKey: string, ctx?: StageContext): Promise<StageArtifact[]>;
}

const stages = new Map<string, StageHandler>();

export function registerStage(handler: StageHandler): void {
  stages.set(handler.stage, handler);
}

export function getStage(stage: string): StageHandler | null {
  return stages.get(stage) ?? null;
}

export function allStages(): StageHandler[] {
  return Array.from(stages.values());
}

if (process.env.NODE_ENV !== "production") {
  registerStage({
    stage: "noop",
    async plan() {
      return ["noop-1"];
    },
    async run(_build, chunkKey) {
      return [{ chunkKey, data: { ok: true }, authoredBy: "ai:noop" }];
    },
  });
}

/** Test-only stage registration; refused in production. */
export function registerTestStage(handler: StageHandler): void {
  if (process.env.NODE_ENV === "production") throw new Error("[market-builder] test stages are refused in production");
  registerStage(handler);
}

/** Test-only removal, used to prove start refuses when no stage is registered. */
export function unregisterStageForTest(stage: string): void {
  if (process.env.NODE_ENV === "production") throw new Error("[market-builder] test stages are refused in production");
  stages.delete(stage);
}
