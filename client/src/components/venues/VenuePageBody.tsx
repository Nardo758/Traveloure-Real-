/**
 * The venue "what's on" page body (board-venue-whats-on, view 1). Pure: everything it shows comes from the payload,
 * and the three controls that need an account or a plan (Save, Share, Add to plan) arrive as render props, so the
 * route supplies the real ones and a test or a capture supplies plain ones.
 *
 * What is never drawn: a photo block without a licensed cover (Q5), a map without a stored point, Save without a
 * linked place (Q4), "Add to plan" for the venue itself (Q3), a past event.
 */
import React, { type ReactNode } from "react";
import { DetailsMap } from "@/components/details/DetailsMap";
import { PhotoCreditLine } from "@/components/details/PhotoCredit";
import { asCoord } from "@/lib/details-map";
import { TITLE_FONT } from "@/lib/title-font";
import {
  VENUE_PAGE_COPY as COPY, venueBackLinks, venueCoverPhoto, venueDateTile, venueEventLine, venueHoursCheckedLine, venueLongDate,
  venueSaveItem, venueWhereLine, type VenuePageData,
} from "@/lib/venue-page";
import type { SaveItemBody } from "@shared/saved-items";

type VenueEvent = VenuePageData["events"][number];

const NAVY = "var(--earn-navy, #1E3A5F)";
const MUTED = "var(--earn-muted, #63605A)";
const BORDER = "var(--earn-border, #E7E4DD)";
const BTN = "inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-lg border px-3.5 text-[13px] font-semibold";

function Badge({ tone, children, testId }: { tone: "tonight" | "weekend" | "free"; children: ReactNode; testId: string }) {
  const style =
    tone === "tonight" ? { background: "#1E3A5F", color: "#fff" } : tone === "weekend" ? { background: "#FFF1D6", color: "#7A5200" } : { background: "#E3F3EC", color: "#1F6B4C" };
  return (
    <span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={style} data-testid={testId}>
      {children}
    </span>
  );
}

export function VenueEventRow({
  event,
  onDetails,
  renderAdd,
}: {
  event: VenueEvent;
  onDetails?: (event: VenueEvent) => void;
  renderAdd?: (event: VenueEvent) => ReactNode;
}) {
  const tile = venueDateTile(event.firstDate);
  const { tonight, thisWeekend, free } = event.badges;
  return (
    <li
      className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-3 rounded-[10px] border bg-white px-3 py-2.5 sm:grid-cols-[64px_minmax(0,1fr)_auto]"
      style={{ borderColor: BORDER }}
      data-testid={`venue-event-${event.sourceId ?? event.id}`}
    >
      <div className="rounded-lg border bg-[#FCFBF9] px-0.5 py-1 text-center" style={{ borderColor: BORDER }} aria-hidden="true">
        <span className="block text-[10.5px] uppercase tracking-[0.06em]" style={{ color: MUTED }}>{tile?.month ?? ""}</span>
        <b className="block text-[18px] font-semibold leading-[1.1]" style={{ fontFamily: TITLE_FONT, color: NAVY }}>{tile?.day ?? ""}</b>
      </div>
      <div className="min-w-0">
        <div className="break-words text-[14px] font-bold">{event.title}</div>
        <div className="mt-0.5 text-[12px]" style={{ color: MUTED }} data-testid="venue-event-line">{venueEventLine(event)}</div>
        {tonight || thisWeekend || free ? (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {tonight ? <Badge tone="tonight" testId="venue-badge-tonight">{COPY.tonight}</Badge> : null}
            {thisWeekend && !tonight ? <Badge tone="weekend" testId="venue-badge-weekend">{COPY.thisWeekend}</Badge> : null}
            {free ? <Badge tone="free" testId="venue-badge-free">{COPY.free}</Badge> : null}
          </div>
        ) : null}
      </div>
      <div className="col-span-2 flex flex-wrap gap-1.5 sm:col-span-1 sm:justify-end">
        <button
          type="button"
          className={`${BTN} font-medium`}
          style={{ borderColor: "#D9D5CB", color: "#40505F" }}
          onClick={() => onDetails?.(event)}
          data-testid={`venue-event-details-${event.sourceId ?? event.id}`}
        >
          {COPY.details}
        </button>
        {renderAdd ? renderAdd(event) : null}
      </div>
    </li>
  );
}

function PlaceCard({ page, tiles }: { page: VenuePageData; tiles: boolean }) {
  const { venue, hours } = page;
  const point = asCoord(venue.lat, venue.lng);
  const row = "grid grid-cols-[84px_minmax(0,1fr)] gap-x-2.5 text-[13px]";
  return (
    <aside className="rounded-[10px] border bg-white p-3" style={{ borderColor: BORDER }} data-testid="venue-place-card">
      <div className="flex flex-col gap-1.5">
        {venue.address ? (
          <p className={row} data-testid="venue-address">
            <span style={{ color: MUTED }}>{COPY.address}</span>
            <span className="break-words">{venue.address}</span>
          </p>
        ) : null}
        <p className={row} data-testid="venue-hours">
          <span style={{ color: MUTED }}>{COPY.hours}</span>
          {hours ? (
            <span className="min-w-0">
              {hours.lines.map((line) => (
                <span key={line} className="block break-words">{line}</span>
              ))}
              <a href={hours.sourceUrl} target="_blank" rel="nofollow noopener noreferrer" className="mt-0.5 block text-[12px] underline underline-offset-2" style={{ color: MUTED }} data-testid="venue-hours-checked">
                {venueHoursCheckedLine(hours.checked)}
              </a>
            </span>
          ) : (
            <span data-testid="venue-hours-not-checked">{COPY.hoursNotChecked}</span>
          )}
        </p>
      </div>
      {point ? (
        <div className="relative mt-2.5" data-testid="venue-map-block">
          <DetailsMap item={{ id: `venue-${venue.slug}`, name: venue.name, ...point }} testId="venue-map" tiles={tiles} />
          <p className="mt-1 text-right text-[10px]" style={{ color: MUTED }} data-testid="venue-map-credit">{COPY.osmCredit}</p>
        </div>
      ) : (
        <p className="mt-2 text-[12px]" style={{ color: MUTED }} data-testid="venue-not-on-map">{COPY.notOnMap}</p>
      )}
      {venue.officialUrl && /^https?:\/\//i.test(venue.officialUrl) ? (
        <p className="mt-2.5 text-[13px]">
          <a href={venue.officialUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2" style={{ color: NAVY }} data-testid="venue-official-site">
            {COPY.officialSite}
          </a>
        </p>
      ) : null}
    </aside>
  );
}

export function VenuePageBody({
  page,
  onDetails,
  renderAdd,
  renderSave,
  renderShare,
  tiles = true,
}: {
  page: VenuePageData;
  onDetails?: (event: VenueEvent) => void;
  /** The event's own add control. Left out, no add control is drawn. */
  renderAdd?: (event: VenueEvent) => ReactNode;
  /** Called only when the venue is tied to a place we hold. */
  renderSave?: (item: SaveItemBody) => ReactNode;
  renderShare?: () => ReactNode;
  /** A test or a capture passes false: no tile request. */
  tiles?: boolean;
}) {
  const { venue, events } = page;
  const cover = venueCoverPhoto(page.cover);
  const saveItem = venueSaveItem(venue, page.cover);
  const ended = venueLongDate(page.lastEventEndedOn);
  const save = saveItem && renderSave ? renderSave(saveItem) : null;
  const share = renderShare ? renderShare() : null;
  return (
    <article className="mx-auto w-full max-w-[1120px] px-4 py-6" data-testid="venue-page">
      {cover ? (
        <figure className="relative mb-4 h-[150px] overflow-hidden rounded-[10px] bg-[#E9E5DC] sm:h-[210px]" data-testid="venue-cover">
          <img src={cover.url} alt="" className="h-full w-full object-cover" />
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-3 pb-1.5 pt-4 text-[10.5px] text-white">
            <PhotoCreditLine photo={cover} />
          </figcaption>
        </figure>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: MUTED }}>{COPY.kind}</p>
          <h1 className="mt-0.5 break-words text-[24px] font-semibold leading-[1.2] sm:text-[28px]" style={{ fontFamily: TITLE_FONT, color: NAVY }} data-testid="venue-name">
            {venue.name}
          </h1>
          <p className="text-[14px]" style={{ color: MUTED }} data-testid="venue-where">{venueWhereLine(venue)}</p>
          {save || share ? (
            <div className="mt-2.5 flex flex-wrap gap-2" data-testid="venue-actions">
              {save}
              {share}
            </div>
          ) : null}

          <section className="mt-5" data-testid="venue-whats-on">
            <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold">
              {COPY.whatsOnAt(venue.name)}
              {events.length > 0 ? (
                <span className="text-[12px] font-medium" style={{ color: MUTED }} data-testid="venue-upcoming-count">{COPY.upcoming(events.length)}</span>
              ) : null}
            </h2>
            {events.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {events.map((e) => (
                  <VenueEventRow key={e.id} event={e} onDetails={onDetails} renderAdd={renderAdd} />
                ))}
              </ul>
            ) : (
              <div className="rounded-[10px] border border-dashed bg-[#FCFBF9] p-5 text-center" style={{ borderColor: "#CFCBC1" }} data-testid="venue-empty">
                <p className="text-[14px] font-bold">{COPY.nothingListed(venue.name)}</p>
                {ended ? <p className="mt-0.5 text-[12px]" style={{ color: MUTED }} data-testid="venue-last-ended">{COPY.lastEnded(ended)}</p> : null}
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {venueBackLinks(venue).map((link, i) => (
                    <a
                      key={link.href}
                      href={link.href}
                      className={BTN}
                      style={i === 0 ? { borderColor: NAVY, color: NAVY } : { borderColor: "#D9D5CB", color: "#40505F" }}
                      data-testid={link.testId}
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
        <div className="min-w-0">
          <PlaceCard page={page} tiles={tiles} />
        </div>
      </div>
    </article>
  );
}

/** V22: an unknown address. The city link is offered only when the address names a city. */
export function VenueMissing({ city }: { city?: string | null }) {
  const name = (city ?? "").trim();
  return (
    <div className="mx-auto flex max-w-[720px] flex-col items-start gap-3 px-4 py-10" data-testid="venue-missing">
      <h1 className="text-[24px] font-semibold" style={{ fontFamily: TITLE_FONT, color: NAVY }}>{COPY.notFound}</h1>
      {name ? (
        <a href={`/discover/location/${encodeURIComponent(name)}`} className={BTN} style={{ borderColor: NAVY, color: NAVY }} data-testid="venue-back-city">
          {COPY.seeWhatsOnIn(name)}
        </a>
      ) : null}
    </div>
  );
}
