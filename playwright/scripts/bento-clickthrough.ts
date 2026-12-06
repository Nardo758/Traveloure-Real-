/**
 * Full bento click-through (T3). Test-only.
 *
 * Runs the canonical Kyoto feed at 1024/1280/1440/390, records Add / Book / Details behaviour,
 * photos, price chips and button clipping, and captures the 390 Higashiyama/Kawaramachi headers.
 * It never submits a form, buys, signs up, or edits a DB row.
 *
 * Run: npx tsx playwright/scripts/bento-clickthrough.ts
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { chromium, type BrowserContext, type Page } from "@playwright/test";

const BASE = process.env.DISCOVER_BASE_URL?.replace(/\/$/, "") || "http://localhost:5055";
const FEED = `${BASE}/discover/location/Kyoto`;
const OUT = "deepseek-rebuild-pack/shots/fix-batch-3/clickthrough";
const WIDTHS = [1024, 1280, 1440, 390];

type Row = {
  width: number;
  area: string;
  title: string;
  kind: string;
  add: string;
  book: string;
  bookHref: string | null;
  bookBorder: string;
  bookBg: string;
  details: string;
  photo: string;
  photoCredit: string;
  price: string;
  clip: string;
  detailShot?: string;
  addFailShot?: string;
};

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "tile";

async function close(page: Page) {
  for (let i = 0; i < 4; i++) {
    if (await page.locator('[data-testid="details-view"]').isVisible().catch(() => false)) {
      await page.locator('[data-testid="details-close"]').click().catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    } else if (await page.locator('[data-testid="modal-sign-in"]').isVisible().catch(() => false)) {
      await page.locator('[data-testid="button-signin-dismiss"]').click().catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    } else if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) {
      await page.keyboard.press("Escape").catch(() => {});
    } else break;
    await page.waitForTimeout(120);
  }
}

async function ready(page: Page) {
  await page.goto(FEED, { waitUntil: "domcontentloaded" });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.locator("[data-bento-container]").first().waitFor({ state: "attached", timeout: 30000 });
      break;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1200);
      await page.reload({ waitUntil: "domcontentloaded" });
    }
  }
  await page.waitForFunction(() => !/Loading|wait/i.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1800);
}

const browser = await chromium.launch({ headless: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const rows: Row[] = [];
const anchors: any[] = [];
try {
  for (const width of WIDTHS) {
    console.log("width", width);
    const context: BrowserContext = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await context.newPage();
    await ready(page);

    const sections = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="bento-section-"]')].map((s) => ({
        slug: (s.getAttribute("data-testid") ?? "").replace("bento-section-", ""),
        name: s.querySelector("h3")?.textContent?.trim() ?? "",
      })),
    );
    for (const s of sections) {
      await page.locator(`[data-testid="bento-section-${s.slug}"]`).first().screenshot({ path: `${OUT}/${width}-${s.slug}.png` }).catch(() => {});
    }

    if (width === 390) {
      for (const name of ["Higashiyama", "Kawaramachi / Sanjo"]) {
        const heading = page.getByRole("heading", { name, exact: true }).first();
        await heading.evaluate((el) => el.scrollIntoView()).catch(() => {});
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/390-header-${slug(name)}.png`, fullPage: false }).catch(() => {});
      }
    }

    const anchorsData = await page.evaluate(() =>
      [...document.querySelectorAll('[data-bento-container="A"]')].map((cell) => {
        const art = cell.querySelector("article");
        return {
          area: (cell.closest('[data-testid^="bento-section-"]')?.querySelector("h3")?.textContent ?? "").trim(),
          title: art?.getAttribute("data-title") ?? "",
          hrefs: [...(art?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href")),
        };
      }),
    );
    for (const a of anchorsData) anchors.push({ width, ...a });

    const tiles = await page.evaluate(() =>
      [...document.querySelectorAll("[data-bento-container]")]
        .filter((c) => c.getAttribute("data-bento-container") !== "A")
        .map((c) => {
          const art = c.querySelector("article")!;
          return {
            area: (c.closest('[data-testid^="bento-section-"]')?.querySelector("h3")?.textContent ?? "").trim(),
            title: art.getAttribute("data-title") ?? "",
            kind: art.getAttribute("data-tile-kind") ?? "",
            photo: art.getAttribute("data-photo") ?? "",
            price: [...art.querySelectorAll("span")].map((s) => (s.textContent ?? "").trim()).find((t) => /^[$€£¥]\d/.test(t)) ?? "",
            clip: [...art.querySelectorAll('[data-testid^="bento-add-"],[data-testid^="bento-book-"],[data-testid^="bento-event-tickets-"],[data-testid^="bento-details-"]')].some((b) => b.scrollWidth > b.clientWidth),
          };
        }),
    );

    for (const t of tiles) {
      const tile = page.locator(`[data-title=${JSON.stringify(t.title)}]`).first();
      let add = "not clicked";
      let addFailShot: string | undefined;
      const addButton = tile.locator('[data-testid^="bento-add-"]').first();
      if ((await addButton.count()) > 0) {
        await addButton.click({ timeout: 5000 }).catch(() => {});
        const appeared = await Promise.race([
          page
            .waitForSelector('[data-testid="dialog-add-to-experience"], [data-testid="modal-sign-in"], [data-testid*="toast"], [role="dialog"]', { timeout: 3000 })
            .then(() => true)
            .catch(() => false),
          page.waitForTimeout(3000).then(() => false),
        ]);
        add = appeared
          ? (await page.locator('[data-testid="dialog-add-to-experience"]').isVisible().catch(() => false)
            ? "dialog-add-to-experience"
            : (await page.locator('[data-testid="modal-sign-in"]').isVisible().catch(() => false)
              ? "sign-in prompt"
              : "toast/dialog"))
          : "FAIL: nothing in 3000ms";
        if (!appeared) {
          addFailShot = `${width}-add-fail-${slug(t.title)}.png`;
          await page.screenshot({ path: `${OUT}/${addFailShot}` }).catch(() => {});
        }
        await close(page);
      }

      let book = "no Book";
      let bookHref: string | null = null;
      let bookBorder = "";
      let bookBg = "";
      const bookButton = tile.locator('[data-testid^="bento-book-"], [data-testid^="bento-event-tickets-"]').first();
      if ((await bookButton.count()) > 0) {
        bookHref = await bookButton.getAttribute("href").catch(() => null);
        const style = await bookButton.evaluate((el) => ({ border: getComputedStyle(el).borderColor, bg: getComputedStyle(el).backgroundColor })).catch(() => ({ border: "", bg: "" }));
        bookBorder = style.border;
        bookBg = style.bg;
        const before = page.url();
        const beforePages = new Set(context.pages());
        let popup: Page | null = null;
        const onPage = (p: Page) => { if (!beforePages.has(p)) popup = p; };
        context.on("page", onPage);
        await bookButton.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(600);
        context.off("page", onPage);
        book = popup ? `new tab ${(() => { try { return new URL((popup as Page).url()).host; } catch { return "unknown"; } })()}` : page.url() !== before ? `navigated ${new URL(page.url()).pathname}` : "stayed";
        if (popup) await (popup as Page).close().catch(() => {});
        if (page.url() !== before) { await ready(page); }
        await close(page);
      }

      let details = "not clicked";
      let detailShot: string | undefined;
      let photoCredit = t.photo === "photo" ? "front none (by design); Details credit pending" : "n/a";
      const detailsButton = tile.locator('[data-testid^="bento-details-"]').first();
      if ((await detailsButton.count()) > 0) {
        await detailsButton.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(700);
        if (await page.locator('[data-testid="details-view"]').isVisible().catch(() => false)) {
          details = "sheet open";
          if (t.photo === "photo") {
            const linked = await page.locator('[data-testid="details-photo-credit"] a[href]').count();
            photoCredit = linked > 0 ? `Details linked credit (${linked})` : "FAIL: Details has no linked credit";
          }
          detailShot = `${width}-details-${slug(t.title)}.png`;
          await page.screenshot({ path: `${OUT}/${detailShot}` }).catch(() => {});
        } else if (page.url() !== FEED) {
          details = `navigated ${new URL(page.url()).pathname}`;
          detailShot = `${width}-details-${slug(t.title)}.png`;
          await page.screenshot({ path: `${OUT}/${detailShot}` }).catch(() => {});
          await ready(page);
        } else details = "nothing seen";
        await close(page);
      }

      rows.push({
        width,
        area: t.area,
        title: t.title,
        kind: t.kind,
        add,
        book,
        bookHref,
        bookBorder,
        bookBg,
        details,
        photo: t.photo,
        photoCredit,
        price: t.price,
        clip: t.clip ? "CLIPPED" : "ok",
        detailShot,
        addFailShot,
      });
    }
    await context.close();
  }

  const failed = rows.filter((r) => r.add.startsWith("FAIL") || r.clip === "CLIPPED" || r.details === "nothing seen" || r.details === "not clicked" || r.photoCredit.startsWith("FAIL"));
  const lines = [
    "# Full bento click-through",
    "",
    `Feed: ${FEED}`,
    `Widths: ${WIDTHS.join(", ")}`,
    "",
    `Rows: ${rows.length}; FAIL rows: ${failed.length}.`,
    "",
    "| width | area | tile | Add | Book | Book href | border / bg | Details | photo | price | clip |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.width} | ${r.area} | ${r.title} | ${r.add} | ${r.book} | ${r.bookHref ?? "-"} | ${r.bookBorder} / ${r.bookBg} | ${r.details} | ${r.photo} | ${r.price || "-"} | ${r.clip} |`),
    "",
    "## Anchors",
    "",
    ...anchors.map((a) => `- ${a.width} | ${a.area} | ${a.title} | ${(a.hrefs ?? []).join(", ")}`),
  ];
  writeFileSync(`${OUT}/results.json`, `${JSON.stringify({ feed: FEED, widths: WIDTHS, rows, anchors, failed: failed.length }, null, 2)}\n`, "utf8");
  writeFileSync(`${OUT}/RESULTS.md`, `${lines.join("\n")}\n`, "utf8");
  console.log(JSON.stringify({ rows: rows.length, failed: failed.length, out: OUT }, null, 2));
} finally {
  await browser.close();
}
