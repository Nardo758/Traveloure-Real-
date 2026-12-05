/**
 * CT: scripted bento click-through (a script, not CI).
 *
 * Against the canonical Kyoto feed on localhost:5055, at 1024/1280/1440/390:
 *   - screenshots every area section
 *   - clicks Add, Book / Get tickets and Details on every S / W / F tile; records what each did;
 *     screenshots Details and closes it
 *   - records every anchor button href without clicking
 *   - audits the DOM against the blueprint front rules and B1's no-clip rule
 *
 * Never submits a form or buys anything: sign-in dialogs and payment pages are opened, recorded and
 * closed. Output: deepseek-rebuild-pack/shots/fix-batch-2/clickthrough/.
 *
 * Run: npx tsx playwright/scripts/bento-clickthrough.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type BrowserContext, type Page } from "@playwright/test";

const BASE = process.env.DISCOVER_BASE_URL?.replace(/\/$/, "") || "http://localhost:5055";
const FEED = `${BASE}/discover/location/Kyoto`;
const OUT = "deepseek-rebuild-pack/shots/fix-batch-2/clickthrough";
const WIDTHS = (process.env.CT_WIDTHS ? process.env.CT_WIDTHS.split(",").map(Number) : [1024, 1280, 1440, 390]) as number[];

type Row = {
  width: number;
  area: string;
  tile: string;
  kind: string;
  add: string;
  book: string;
  details: string;
  audit: string;
  detailsShot?: string;
};

const slug = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "tile";

async function newPage(context: BrowserContext, width: number): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto(FEED, { waitUntil: "domcontentloaded" });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.locator("[data-bento-container]").first().waitFor({ state: "attached", timeout: 30000 });
      break;
    } catch (err) {
      console.error("CT feed did not render", { attempt, url: page.url(), title: await page.title().catch(() => ""), body: (await page.locator("body").innerText().catch(() => "")).slice(0, 300) });
      if (attempt === 3) throw err;
      await page.waitForTimeout(1200);
      await page.reload({ waitUntil: "domcontentloaded" });
    }
  }
  await page.waitForTimeout(2200);
  return page;
}

async function closeOverlays(page: Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    if (await page.locator('[data-testid="details-view"]').isVisible().catch(() => false)) {
      await page.locator('[data-testid="details-close"]').click().catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    } else if (await page.locator('[data-testid="modal-sign-in"]').isVisible().catch(() => false)) {
      await page.locator('[data-testid="button-signin-dismiss"]').click().catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    } else if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) {
      await page.keyboard.press("Escape").catch(() => {});
    } else {
      break;
    }
    await page.waitForTimeout(150);
  }
}

async function clickAndRecord(
  page: Page,
  context: BrowserContext,
  title: string,
  action: "add" | "book" | "details",
): Promise<{ result: string; detailsOpening: boolean }> {
  const attr = JSON.stringify(title);
  const tile = page.locator(`[data-title=${attr}]`).first();
  await tile.scrollIntoViewIfNeeded().catch(() => {});
  const prefix = action === "add" ? "bento-add-" : action === "book" ? "bento-book-" : "bento-details-";
  let button = tile.locator(`[data-testid^="${prefix}"]`).first();
  if (action === "book" && (await button.count()) === 0) {
    button = tile.locator('[data-testid^="bento-event-tickets-"]').first();
  }
  if ((await button.count()) === 0) return { result: "button missing", detailsOpening: false };

  const before = page.url();
  const beforePages = new Set(context.pages());
  let popup: Page | null = null;
  const onPage = (p: Page) => {
    if (!beforePages.has(p)) popup = p;
  };
  context.on("page", onPage);
  try {
    await button.click({ timeout: 6000 });
    await page.waitForTimeout(700);
  } catch (err: any) {
    context.off("page", onPage);
    return { result: `click failed: ${String(err?.message ?? err).slice(0, 60)}`, detailsOpening: false };
  }
  context.off("page", onPage);

  const detailsOpening = action === "details" && (await page.locator('[data-testid="details-view"]').isVisible().catch(() => false));
  let result = "nothing visible";
  if (popup) {
    const host = (() => {
      try {
        return new URL((popup as Page).url()).host;
      } catch {
        return "new tab";
      }
    })();
    result = `new tab ${host}`;
    await (popup as Page).close().catch(() => {});
  } else if (await page.locator('[data-testid="modal-sign-in"]').isVisible().catch(() => false)) {
    result = "sign-in dialog";
  } else if (await page.locator('[data-testid="details-view"]').isVisible().catch(() => false)) {
    result = "details sheet";
  } else if (page.url() !== before) {
    const path = (() => {
      try {
        return new URL(page.url()).pathname;
      } catch {
        return page.url();
      }
    })();
    result = `navigated ${path}`;
    await page.goto(FEED, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1200);
  } else if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) {
    result = "dialog";
  }
  return { result, detailsOpening };
}

async function auditPage(page: Page): Promise<any> {
  return page.evaluate(() => {
    const results: any[] = [];
    const cells = [...document.querySelectorAll("[data-bento-container]")];
    for (const cell of cells) {
      const art = cell.querySelector("article");
      if (!art) continue;
      const container = cell.getAttribute("data-bento-container");
      const title = art.getAttribute("data-title") ?? "";
      const kind = art.getAttribute("data-tile-kind") ?? (art.getAttribute("data-anchor-kind") ? "anchor" : "");
      const isAnchor = container === "A";
      const add = art.querySelector('[data-testid^="bento-add-"]');
      const book = art.querySelector('[data-testid^="bento-book-"],[data-testid^="bento-event-tickets-"]');
      const details = art.querySelector('[data-testid^="bento-details-"]');
      const hook = art.querySelector('[data-testid="bento-hook"]');
      const metas = art.querySelectorAll('[data-testid="bento-meta"]');
      const buttons = [...art.querySelectorAll('[data-testid^="bento-add-"],[data-testid^="bento-book-"],[data-testid^="bento-event-tickets-"],[data-testid^="bento-details-"]')];
      const rows = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
      const badgeSpans = [...art.querySelectorAll("span")].filter((s) => {
        const t = (s.textContent ?? "").trim();
        return /^(Do|DO|Eat|Stay|Photo spot|EVENT|READY-MADE)$/.test(t);
      });
      const clip = buttons.some((b) => b.scrollWidth > b.clientWidth);
      const hooks = hook ? [...(hook.className.match(/line-clamp-(\d)/g) ?? [])] : [];
      const coral = /earn-coral-ink/.test(art.outerHTML);
      const pass =
        (isAnchor
          ? !add && !book && !details && !hook && badgeSpans.length === 0
          : !!add && !!book && !!details && buttons.length === 3 && [...buttons].indexOf(add!) === 0 &&
            [...buttons].indexOf(book!) === 1 && [...buttons].indexOf(details!) === 2 &&
            !["Do", "DO"].includes((badgeSpans[0]?.textContent ?? "").trim()) &&
            badgeSpans.length <= 1 &&
            metas.length <= 1 &&
            !/Hours|Admission/.test((art.textContent ?? "")) &&
            !clip &&
            rows.size === 1 &&
            hooks.length <= 1) &&
        !coral;
      results.push({
        area: (cell.closest('[data-testid^="bento-section-"]')?.querySelector("h3")?.textContent ?? "").trim(),
        title,
        kind,
        container,
        pass,
        buttons: buttons.length,
        clip,
        oneLine: rows.size === 1,
        badges: badgeSpans.map((s) => (s.textContent ?? "").trim()),
        metas: metas.length,
        hookClamp: hooks.join(","),
        coral,
      });
    }
    return results;
  });
}

const browser = await chromium.launch({ headless: true });
mkdirSync(OUT, { recursive: true });
const results: Row[] = [];
const anchorHrefs: any[] = [];
try {
  for (const width of WIDTHS) {
    console.log("CT width", width);
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await newPage(context, width);

    const sections = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="bento-section-"]')].map((s) => ({
        slug: (s.getAttribute("data-testid") ?? "").replace("bento-section-", ""),
        title: s.querySelector("h3")?.textContent?.trim() ?? "",
      })),
    );
    for (const section of sections) {
      await page
        .locator(`[data-testid="bento-section-${section.slug}"]`)
        .first()
        .screenshot({ path: `${OUT}/${width}-${section.slug}.png` })
        .catch(() => {});
    }

    // Anchors: hrefs only.
    const anchors = await page.evaluate(() =>
      [...document.querySelectorAll('[data-bento-container="A"]')].map((cell) => {
        const art = cell.querySelector("article");
        return {
          area: (cell.closest('[data-testid^="bento-section-"]')?.querySelector("h3")?.textContent ?? "").trim(),
          title: art?.getAttribute("data-title") ?? "",
          hrefs: [...(art?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href")),
        };
      }),
    );
    for (const anchor of anchors) anchorHrefs.push({ width, ...anchor });

    const tiles = await page.evaluate(() =>
      [...document.querySelectorAll("[data-bento-container]")]
        .filter((c) => c.getAttribute("data-bento-container") !== "A")
        .map((c) => {
          const art = c.querySelector("article")!;
          return {
            area: (c.closest('[data-testid^="bento-section-"]')?.querySelector("h3")?.textContent ?? "").trim(),
            title: art.getAttribute("data-title") ?? "",
            kind: art.getAttribute("data-tile-kind") ?? "",
          };
        }),
    );

    for (const tile of tiles) {
      const add = await clickAndRecord(page, context, tile.title, "add");
      await closeOverlays(page);
      const book = await clickAndRecord(page, context, tile.title, "book");
      await closeOverlays(page);
      const details = await clickAndRecord(page, context, tile.title, "details");
      let detailsShot: string | undefined;
      if (details.detailsOpening) {
        detailsShot = `${width}-details-${slug(tile.title)}.png`;
        await page.screenshot({ path: `${OUT}/${detailsShot}`, fullPage: false }).catch(() => {});
      }
      await closeOverlays(page);
      const audit = (await auditPage(page)).find((r) => r.title === tile.title);
      results.push({
        width,
        area: tile.area,
        tile: tile.title,
        kind: tile.kind,
        add: add.result,
        book: book.result,
        details: details.result,
        audit: audit ? (audit.pass ? "pass" : `fail: ${JSON.stringify(audit)}`) : "not found",
        detailsShot,
      });
    }

    await context.close();
  }

  mkdirSync(OUT, { recursive: true });
  const auditCounts = results.reduce(
    (acc, r) => {
      if (r.audit === "pass") acc.pass += 1;
      else acc.fail += 1;
      return acc;
    },
    { pass: 0, fail: 0 },
  );
  writeFileSync(`${OUT}/results.json`, `${JSON.stringify({ feed: FEED, widths: WIDTHS, audits: auditCounts, anchorHrefs, rows: results }, null, 2)}\n`, "utf8");

  const lines = [
    "# Bento click-through",
    "",
    `Feed: ${FEED}`,
    `Widths: ${WIDTHS.join(", ")}`,
    "",
    `Audit: ${auditCounts.pass} pass, ${auditCounts.fail} fail.`,
    "",
    "| width | area | tile | Add | Book | Details | audit |",
    "|---|---|---|---|---|---|---|",
    ...results.map((r) => `| ${r.width} | ${r.area} | ${r.tile} | ${r.add} | ${r.book} | ${r.details} | ${r.audit} |`),
    "",
  ];
  writeFileSync(`${OUT}/RESULTS.md`, lines.join("\n"), "utf8");
  console.log(JSON.stringify({ rows: results.length, audits: auditCounts, out: OUT }, null, 2));
} finally {
  await browser.close();
}
