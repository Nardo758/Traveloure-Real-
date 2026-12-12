/**
 * H6 (2026-12-05): read-only export of the hook-drafting sheet for one city.
 *
 * It calls the SAME location-view assembly as the API feed (so any approved `data.hook` is in hand),
 * then reads the rendered page in DOM order so the sheet is exactly the tiles a traveler sees:
 * one row per tile, with the data Leon/Claude draft from. It writes one file and nothing else.
 *
 *   npx tsx scripts/export-tile-hook-sheet.ts --city Kyoto
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";
import { tileHookKey } from "@shared/tile-hook";

if (process.env.NODE_ENV === "production") {
  console.error("refusing to export tile-hook sheets with NODE_ENV=production");
  process.exit(1);
}

const args = process.argv.slice(2);
const cityIndex = args.indexOf("--city");
const city = (cityIndex >= 0 ? args[cityIndex + 1] : "Kyoto")?.trim() || "Kyoto";
const citySlug = city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const OUT = `deepseek-rebuild-pack/hooks/${citySlug}-hook-sheet.json`;
const BASE = process.env.DISCOVER_BASE_URL?.replace(/\/$/, "") || "http://localhost:5055";

const { locationViewService } = await import("../server/services/location-view.service");
const view: any = await locationViewService.getLocationView(city, null, {});

type Entry = { kind: string; data: any };
const byId = new Map<string, Entry>();
const byTitle = new Map<string, Entry>();
const addEntry = (entry: Entry) => {
  const data = entry.data ?? {};
  const ids = [data.id, data.sourceId, data.placeName].filter((value) => typeof value === "string" && value);
  for (const id of ids) byId.set(String(id), entry);
  const title = data.placeName ?? data.serviceName ?? data.title;
  if (typeof title === "string" && title) byTitle.set(title, entry);
};
for (const gem of view.gems?.data ?? []) addEntry({ kind: "loose-gem", data: gem });
for (const service of view.services?.data ?? []) addEntry({ kind: "vendor-service", data: service });
for (const event of view.events?.data?.events ?? []) addEntry({ kind: "event", data: event });

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(`${BASE}/discover/location/${encodeURIComponent(city)}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll("[data-bento-container]").length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(2500);

  const raw = await page.evaluate(() =>
    [...document.querySelectorAll("[data-bento-container]")].map((cell) => {
      const article = cell.querySelector("article");
      const section = cell.closest('[data-testid^="bento-section-"]');
      const details = article?.querySelector('[data-testid^="bento-details-"]')?.getAttribute("data-testid") ?? "";
      return {
        title: article?.getAttribute("data-title") ?? "",
        kind: article?.getAttribute("data-tile-kind") ?? (article?.getAttribute("data-anchor-kind") ? "recruit-anchor" : ""),
        area: section?.querySelector("h3")?.textContent?.trim() ?? "",
        photo: article?.getAttribute("data-photo") === "photo",
        hook: article?.querySelector('[data-testid="bento-hook"]')?.textContent?.trim() ?? null,
        details,
      };
    }),
  );

  const resolve = (details: string, title: string): Entry | null => {
    const rawId = details.replace("bento-details-", "");
    const candidates = [rawId];
    if (rawId.startsWith("vsvc-")) candidates.push(rawId.slice(5));
    if (rawId.startsWith("gem-")) candidates.push(rawId.slice(4));
    if (rawId.startsWith("event-")) candidates.push(rawId.slice(6));
    for (const id of candidates) {
      const found = byId.get(id);
      if (found) return found;
    }
    return byTitle.get(title) ?? null;
  };

  const rows = raw.map((tile) => {
    const anchor = tile.kind === "recruit-anchor";
    const entry = anchor ? null : resolve(tile.details, tile.title);
    const data = entry?.data ?? {};
    const subjectKey = entry ? tileHookKey({ kind: entry.kind, data }) : null;
    const currentHook = tile.hook;
    const authored = Boolean(data.hook && currentHook === data.hook);
    const rule = !currentHook ? "none" : authored ? "authored" : currentHook.startsWith("Good for ") ? "good for" : "first sentence";
    return {
      subjectKey,
      kind: anchor ? "recruit-anchor" : (entry?.kind ?? tile.kind),
      area: tile.area,
      title: tile.title,
      description: typeof data.description === "string" ? data.description : "",
      whyLocalsLoveIt: typeof data.whyLocalsLoveIt === "string" ? data.whyLocalsLoveIt : null,
      bestFor: Array.isArray(data.bestFor) ? data.bestFor : [],
      currentHook,
      currentHookRule: rule,
      hasPhoto: tile.photo,
      ...(subjectKey ? {} : { nullReason: anchor ? "anchor tile (hooks on anchors are out of scope, H7)" : "no stable key from the feed item" }),
    };
  });

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(rows, null, 2)}\n`, "utf8");
  const rules = rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.currentHookRule] = (acc[row.currentHookRule] ?? 0) + 1;
    return acc;
  }, {});
  console.log(JSON.stringify({ city, rows: rows.length, rules, output: OUT }, null, 2));
} finally {
  await browser.close();
}
