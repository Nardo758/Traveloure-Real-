/**
 * Weekend digest email (#7): the composer. Pure: it takes the selected events, the optional plan block, the already
 * rendered marketing footer and the links, and returns subject, HTML and plain text. No database, no clock, no network.
 *
 * Ordered blocks: [top slot] [events] [plan] [bottom slot]. The free digest leaves both slots empty; the Plus build
 * fills the top slot (the day trip) and the free digest's bottom slot (the one-line teaser) without a rewrite.
 *
 * Photos: only a photo the event page itself may show (cityEventPhoto), and only with its author and license on file.
 * Anything else, including every Google photo, draws the date tile instead.
 */
import { cityEventPhoto } from "@shared/city-events";
import {
  WEEKEND_DIGEST_COPY as COPY,
  digestEventBadges,
  digestEventLine,
  digestShortDate,
  type DigestEventInput,
  type DigestPlanBlock,
  type DigestVariant,
  type DigestWindow,
} from "@shared/weekend-digest";
import { escHtml, stripCrLf } from "../utils/email-escape";

export const DIGEST_LINK_TAG = "utm_source=weekend_digest";

export interface DigestEmailInput {
  cityName: string;
  marketKey: string;
  window: DigestWindow;
  events: readonly DigestEventInput[];
  plan: DigestPlanBlock | null;
  variant: DigestVariant;
  /** Absolute origin, no trailing slash. */
  baseUrl: string;
  unsubscribeUrl: string;
  /** The marketing identity lines, already rendered by the marketing footer service. */
  footer: { html: string; text: string };
  /** Reserved for the Plus build. Empty in the free digest. */
  topSlot?: { html: string; text: string } | null;
  bottomSlot?: { html: string; text: string } | null;
}

export interface DigestEmail { subject: string; preview: string; html: string; text: string; eventCount: number }

const NAVY = "#1E3A5F";
const MUTED = "#63605a";
const FONT = "font-family:Arial,Helvetica,sans-serif;";

const tagged = (url: string) => `${url}${url.includes("?") ? "&" : "?"}${DIGEST_LINK_TAG}`;

export function digestEventUrl(baseUrl: string, sourceId: string): string {
  return tagged(`${baseUrl}/events/${encodeURIComponent(sourceId)}`);
}
export function digestCityUrl(baseUrl: string, marketKey: string): string {
  return tagged(`${baseUrl}/discover/location/${encodeURIComponent(marketKey)}`);
}
export function digestPlanUrl(baseUrl: string, tripId: string): string {
  return tagged(`${baseUrl}/plans/${encodeURIComponent(tripId)}`);
}

/** The photo the email may draw for an event, with its credit, or null for the date tile. */
export function digestEventPhoto(e: DigestEventInput, baseUrl: string): { src: string; credit: string } | null {
  const photo = cityEventPhoto(e.imagePath ?? null);
  const author = (e.imageAuthor ?? "").trim();
  const license = (e.imageLicense ?? "").trim();
  if (!photo || !author || !license) return null;
  const src = photo.src.startsWith("/") ? `${baseUrl}${photo.src}` : photo.src;
  if (!/^https?:\/\//.test(src)) return null;
  return { src, credit: `Photo: ${author}, ${license}` };
}

function pill(text: string, bg: string, fg: string): string {
  return `<span style="display:inline-block;${FONT}font-size:11px;font-weight:bold;border-radius:999px;padding:3px 9px;margin:0 4px 4px 0;background:${bg};color:${fg};">${escHtml(text)}</span>`;
}

function eventHtml(e: DigestEventInput, input: DigestEmailInput): string {
  const b = digestEventBadges(e, input.window);
  const pills = [
    b.tonight ? pill(COPY.tonight, NAVY, "#ffffff") : "",
    b.thisWeekend ? pill(COPY.thisWeekend, "#FFF1D6", "#7a5200") : "",
    b.free ? pill(COPY.free, "#E3F3EC", "#1f6b4c") : "",
    b.expert ? pill(COPY.fromExpert, "#F4E9F1", "#6b2f5a") : "",
  ].join("");
  const photo = digestEventPhoto(e, input.baseUrl);
  const day = e.firstDate < input.window.sendDate ? input.window.sendDate : e.firstDate;
  const [, month, dom] = digestShortDate(day).replace(",", "").split(" ");
  const picture = photo
    ? `<img src="${escHtml(photo.src)}" alt="" width="552" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:8px 8px 0 0;">` +
      `<div style="${FONT}font-size:10px;color:${MUTED};padding:3px 12px 0;">${escHtml(photo.credit)}</div>`
    : `<div style="background:#F4F1EA;border-radius:8px 8px 0 0;padding:14px 12px;${FONT}color:${NAVY};"><span style="font-size:22px;font-weight:bold;">${escHtml(dom)}</span> <span style="font-size:11px;color:${MUTED};text-transform:uppercase;">${escHtml(month)}</span></div>`;
  const credit = b.expert ? `<div style="${FONT}font-size:12px;color:${MUTED};margin-top:3px;">${escHtml(COPY.expertCredit(e.sharedBy!.name.trim()))}</div>` : "";
  const url = digestEventUrl(input.baseUrl, String(e.sourceId));
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E7E4DD;border-radius:8px;margin:0 0 12px;"><tr><td>` +
    picture +
    `<div style="padding:10px 12px 12px;">${pills}` +
    `<div style="${FONT}font-size:15px;font-weight:bold;color:#1c1b1a;margin-top:2px;">${escHtml(e.title)}</div>` +
    `<div style="${FONT}font-size:12px;color:${MUTED};margin-top:3px;">${escHtml(digestEventLine(e, input.window))}</div>` +
    credit +
    `<div style="margin-top:8px;"><a href="${escHtml(url)}" style="${FONT}font-size:13px;font-weight:bold;color:${NAVY};">${escHtml(COPY.seeEvent)}</a></div>` +
    `</div></td></tr></table>`
  );
}

function eventText(e: DigestEventInput, input: DigestEmailInput): string {
  const b = digestEventBadges(e, input.window);
  const tags = [b.tonight ? COPY.tonight : "", b.thisWeekend ? COPY.thisWeekend : "", b.free ? COPY.free : "", b.expert ? COPY.fromExpert : ""].filter(Boolean).join(", ");
  return [
    `${e.title}${tags ? ` (${tags})` : ""}`,
    digestEventLine(e, input.window),
    b.expert ? COPY.expertCredit(e.sharedBy!.name.trim()) : "",
    `${COPY.seeEvent}: ${digestEventUrl(input.baseUrl, String(e.sourceId))}`,
  ].filter(Boolean).join("\n");
}

function planHtml(plan: DigestPlanBlock, baseUrl: string): string {
  const stats = [
    plan.daysToGo != null ? `<b style="font-size:20px;color:${NAVY};">${plan.daysToGo}</b> ${escHtml(COPY.daysToGo(plan.daysToGo))}` : escHtml(COPY.tripOnNow),
    plan.toBook != null ? `<b style="font-size:20px;color:${NAVY};">${plan.toBook}</b> ${escHtml(COPY.stillToBook)}` : "",
  ].filter(Boolean).join(" &nbsp;&nbsp; ");
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F6F9;border:1px solid #D7DEE6;border-radius:8px;margin:16px 0 0;"><tr><td style="padding:14px;">` +
    `<div style="${FONT}font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${NAVY};">${escHtml(COPY.planEyebrow)}</div>` +
    `<div style="${FONT}font-size:15px;font-weight:bold;color:#1c1b1a;margin-top:4px;">${escHtml(plan.title)}</div>` +
    `<div style="${FONT}font-size:12px;color:${MUTED};margin:8px 0 12px;">${stats}</div>` +
    `<a href="${escHtml(digestPlanUrl(baseUrl, plan.tripId))}" style="display:inline-block;${FONT}font-size:13px;font-weight:bold;color:#ffffff;background:#C8443D;border-radius:8px;padding:10px 16px;text-decoration:none;">${escHtml(COPY.openPlan)}</a>` +
    `</td></tr></table>`
  );
}

function planText(plan: DigestPlanBlock, baseUrl: string): string {
  const stats = [
    plan.daysToGo != null ? `${plan.daysToGo} ${COPY.daysToGo(plan.daysToGo)}` : COPY.tripOnNow,
    plan.toBook != null ? `${plan.toBook} ${COPY.stillToBook}` : "",
  ].filter(Boolean).join(", ");
  return [`${COPY.planEyebrow}: ${plan.title}`, stats, `${COPY.openPlan}: ${digestPlanUrl(baseUrl, plan.tripId)}`].join("\n");
}

/**
 * The digest, or null when it must not be sent: no event to show, no city, or no unsubscribe link.
 * The caller records the skip; nothing is substituted.
 */
export function composeWeekendDigestEmail(input: DigestEmailInput): DigestEmail | null {
  const city = stripCrLf(input.cityName).trim();
  const unsubscribeUrl = input.unsubscribeUrl.trim();
  const events = input.events.filter((e) => typeof e.sourceId === "string" && e.sourceId.trim().length > 0);
  if (!city || !unsubscribeUrl || events.length === 0) return null;
  const n = events.length;
  const subject = stripCrLf(COPY.subject(city, n));
  const preview = stripCrLf(COPY.preview(events.map((e) => e.title)));
  const cityUrl = digestCityUrl(input.baseUrl, input.marketKey);
  const prefsUrl = `${input.baseUrl}/settings`;
  const html =
    `<div style="display:none;max-height:0;overflow:hidden;">${escHtml(preview)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F9F8F5;"><tr><td align="center">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;"><tr><td style="padding:20px 24px 8px;">` +
    `<div style="font-family:Georgia,serif;font-size:17px;font-weight:bold;color:${NAVY};">Traveloure</div>` +
    `<div style="${FONT}font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#B8403A;margin-top:14px;">${escHtml(COPY.eyebrow)}</div>` +
    `<h1 style="font-family:Georgia,serif;font-size:22px;line-height:1.2;color:${NAVY};margin:2px 0;">${escHtml(COPY.heading(city))}</h1>` +
    `<div style="${FONT}font-size:12px;color:${MUTED};">${escHtml(COPY.range(input.window.weekendStart, input.window.weekendEnd, n))}</div>` +
    `</td></tr><tr><td style="padding:10px 24px 18px;">` +
    (input.topSlot?.html ?? "") +
    events.map((e) => eventHtml(e, input)).join("") +
    `<a href="${escHtml(cityUrl)}" style="display:inline-block;${FONT}font-size:13px;font-weight:bold;color:#ffffff;background:${NAVY};border-radius:8px;padding:10px 16px;text-decoration:none;">${escHtml(COPY.seeEverything(city))}</a>` +
    (input.plan ? planHtml(input.plan, input.baseUrl) : "") +
    (input.bottomSlot?.html ?? "") +
    `</td></tr><tr><td style="border-top:1px solid #E7E4DD;padding:14px 24px 18px;${FONT}font-size:11.5px;line-height:1.6;color:${MUTED};">` +
    `<div>${escHtml(COPY.reason(city))}</div>` +
    `<div style="margin-top:6px;"><a href="${escHtml(unsubscribeUrl)}" style="color:${NAVY};">${escHtml(COPY.unsubscribe)}</a> &nbsp;&middot;&nbsp; <a href="${escHtml(prefsUrl)}" style="color:${NAVY};">${escHtml(COPY.preferences)}</a></div>` +
    `<div style="margin-top:8px;">${input.footer.html}</div>` +
    `<div style="margin-top:6px;">${escHtml(COPY.photoNote)}</div>` +
    `</td></tr></table></td></tr></table>`;
  const text = [
    COPY.heading(city),
    COPY.range(input.window.weekendStart, input.window.weekendEnd, n),
    input.topSlot?.text ?? "",
    ...events.map((e) => eventText(e, input)),
    `${COPY.seeEverything(city)}: ${cityUrl}`,
    input.plan ? planText(input.plan, input.baseUrl) : "",
    input.bottomSlot?.text ?? "",
    COPY.reason(city),
    `${COPY.preferences}: ${prefsUrl}`,
    input.footer.text,
  ].filter((part) => part.trim().length > 0).join("\n\n");
  return { subject, preview, html, text, eventCount: n };
}
