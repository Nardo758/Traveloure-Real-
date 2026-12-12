/**
 * Board 5 F (2026-12-09) — the READY-MADE plan's Details view, a PAGE and never a modal: one card in the page's own
 * flow like the expert page, Save and Share as icons top right, the action row in the body, no modal bar.
 *
 * The board's shape: gallery and credit, kind, title, chips, the action row, Overview, Day outline, Good to know
 * (Transport, then "Day 1 starts near {station}"), Provider ("Built by {name}, local expert") and Booking (Price).
 *
 * A ready-made has MANY places, so it shows where Day 1 starts instead of one nearest station, and getting to the first
 * stop stays the traveler's own (board 5's note). The Transport row is about between-stops transport, the plan's own
 * line (N42/N43).
 */
import type { ReactNode } from "react";
import { DetailsView } from "./DetailsView";
import { detailsActionSet, shareUrl, type DetailsBookAction } from "./DetailsActions";
import { readyMadeDetailsContent, type TransportInput } from "@/lib/details-sections";
import { parseStoredCredit } from "@/lib/details";
import { heroCreditLine } from "@shared/ready-made-extras";
import { useExpertAvailability } from "@/lib/expert-availability";
import { buildSaveItem } from "@/lib/saved-items";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";

export function ReadyMadeDetails({
  listing,
  city,
  open = true,
  onClose,
  book,
  bookTestId,
  bookingNotes,
}: {
  listing: any;
  city: string;
  open?: boolean;
  onClose: () => void;
  /** The live page's own Book (the purchase flow, or the waitlist link); absent keeps the link to the page. */
  book?: DetailsBookAction | null;
  /** The shipped test id the page's buy control keeps. */
  bookTestId?: string;
  /** The live page's "what the price buys" lines, drawn in the Booking section under Price. */
  bookingNotes?: ReactNode;
}) {
  const expertAvailable = useExpertAvailability({ city });
  if (!listing) return null;

  const detail = listing as any;
  const title = String(detail.title ?? detail.name ?? "");
  // The server's day outline (one derived headline per day) first; the older fixture shapes after it.
  const days: { label: string; value: string }[] = Array.isArray(detail.dayOutline)
    ? detail.dayOutline.map((day: any) => ({ label: `Day ${day?.dayNumber}`, value: String(day?.title ?? "") }))
    : Array.isArray(detail.days)
    ? detail.days.map((day: any, i: number) => ({
        label: String(day?.label ?? `Day ${i + 1}`),
        value: String(day?.value ?? day?.summary ?? ""),
      }))
    : Array.isArray(detail.itinerary)
      ? detail.itinerary.map((day: any, i: number) => ({
          label: String(day?.label ?? `Day ${i + 1}`),
          value: String(day?.value ?? day?.summary ?? ""),
        }))
      : [];
  const price = typeof detail.price === "number" ? `$${detail.price}` : typeof detail.price === "string" ? detail.price : null;

  const content = readyMadeDetailsContent({
    duration: detail.durationDays ? `${detail.durationDays} days` : (detail.durationLabel ?? null),
    city: detail.market ?? city,
    priceNote: price,
    overview: detail.description ?? detail.summary ?? null,
    days,
    // A ready-made's transport line is about the plan between its stops; the stored note follows "Included.".
    transport: detail.transport
      ? ({ where: "between_stops", ...detail.transport, detail: detail.transport.detail ?? detail.transport.note ?? null } as TransportInput)
      : null,
    dayOneStarts:
      detail.dayOneStation || detail.startStation
        ? { station: detail.dayOneStation ?? detail.startStation, walkMinutes: detail.dayOneWalkMinutes ?? detail.startWalkMinutes ?? null }
        : null,
    bullets: detail.goodToKnow ?? null,
    petsWelcome: detail.petsWelcome ?? null,
    authorName: detail.authorName ?? detail.expertName ?? null,
    price,
    bookingNotes,
  });

  // The package's own cover credit, parsed by the ONE credit parser; an uncredited cover is not drawn (V31 rule 1).
  const cover = typeof detail.imageUrl === "string" ? detail.imageUrl : typeof detail.heroImageUrl === "string" ? detail.heroImageUrl : null;
  const stored = detail.heroImageCredit ?? null;
  const storedLine = heroCreditLine(stored);
  const credit =
    parseStoredCredit(typeof detail.imageCredit === "string" ? detail.imageCredit : null) ??
    (stored && storedLine
      ? { author: stored.author ?? "", source: stored.source ?? "", licence: stored.licence ?? "", sourceUrl: stored.sourceUrl ?? null, licenceUrl: stored.licenceUrl ?? null, display: storedLine }
      : null);
  const photos =
    cover && credit
      ? [
          {
            url: cover,
            author: credit.author,
            source: credit.source,
            licence: credit.licence,
            sourceUrl: credit.sourceUrl,
            licenceUrl: credit.licenceUrl,
            display: typeof detail.imageCreditDisplay === "string" && detail.imageCreditDisplay.trim() ? detail.imageCreditDisplay : credit.display,
            creditRequired: true,
          },
        ]
      : [];

  // Dec 10 2026: a ready-made comes complete, so its actions are Book (the purchase flow on its page), Ask an expert and Save; it is
  // never added to a plan. Save needed "package" on the saved-content allowlist, an app-level list, no migration.
  const saveItem = buildSaveItem({
    contentType: "package",
    contentId: detail.id,
    name: title,
    image: cover,
    city,
  });

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `btn-details-rm-${detail.id}`,
    ask: expertAvailable ? { city, subject: title } : null,
    ...(bookTestId ? { testIds: { book: bookTestId } } : {}),
    book: book !== undefined ? book : { kind: "link", href: `/ready-made/${detail.id}`, label: PLAN_ACTIONS_COPY.book },
    save: saveItem,
    share: { title, url: shareUrl(`/ready-made/${detail.id}`) },
  });

  // The page's own row is Ask an expert and Book; Save and Share are the icons top right, as on the expert page.
  const { save: _save, share: _share, ...rowActions } = actions;

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      layout="profile"
      galleryFirst
      title={title}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={photos}
      actions={rowActions}
      topIcons={icons}
    />
  );
}
