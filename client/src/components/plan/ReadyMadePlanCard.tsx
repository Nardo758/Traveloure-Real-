/**
 * The bought ready-made's own facts on its plan (Dec 10 2026: once bought, a ready-made has every feature of the trip
 * card): the hero photo with its credit, "Built by {expert}", the transport line and the Good to know list.
 *
 * Read through `ready_made_purchases` (the existing by-clone read, the same query the concierge card uses), so it
 * draws only on a plan the caller bought as a ready-made and nothing on any other plan. A row nobody stored is not
 * drawn; a photo with no stored credit is not sent by the server and so is not drawn.
 */
import { useQuery } from "@tanstack/react-query";
import { PhotoCreditLine } from "@/components/details/PhotoCredit";
import { isPhotoUsable } from "@/lib/details";
import { builtByLine, DETAILS_SECTION_TITLES, petsRow, transportRow } from "@/lib/details-sections";
import { heroCreditLine, stopLengthLabel, type ReadyMadeHeroCredit, type ReadyMadeTransport } from "@shared/ready-made-extras";

export type BoughtReadyMade = {
  id: string;
  title: string | null;
  builtBy: string | null;
  heroImageUrl: string | null;
  heroImageCredit: ReadyMadeHeroCredit | null;
  transport: ReadyMadeTransport | null;
  goodToKnow: string[] | null;
  /** The expert's stored pets answer; null or absent = not stated, and no row is drawn. */
  petsWelcome?: boolean | null;
};

/** The ready-made this plan was bought as, or null (not bought as one, not the buyer, or still loading). */
export function useBoughtReadyMade(tripId: string | null | undefined): BoughtReadyMade | null {
  const { data } = useQuery<{ purchase: unknown | null; listing?: BoughtReadyMade | null }>({
    queryKey: [`/api/ready-made/purchases/by-clone/${tripId}`],
    enabled: !!tripId,
    staleTime: 30_000,
  });
  return data?.purchase && data.listing ? data.listing : null;
}

/** The stop's stored description, length, pickup point and drop-off point, as label and value rows. */
export function stopDetailRows(a: {
  description?: string | null;
  stopLengthMinutes?: number | null;
  pickupPoint?: string | null;
  dropOffPoint?: string | null;
} | null | undefined): { label: string; value: string; testId: string }[] {
  const rows: { label: string; value: string; testId: string }[] = [];
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const description = text(a?.description);
  const length = stopLengthLabel(a?.stopLengthMinutes);
  const pickup = text(a?.pickupPoint);
  const dropOff = text(a?.dropOffPoint);
  if (description) rows.push({ label: STOP_DETAIL_LABELS.description, value: description, testId: "stop-description" });
  if (length) rows.push({ label: STOP_DETAIL_LABELS.length, value: length, testId: "stop-length" });
  if (pickup) rows.push({ label: STOP_DETAIL_LABELS.pickup, value: pickup, testId: "stop-pickup" });
  if (dropOff) rows.push({ label: STOP_DETAIL_LABELS.dropOff, value: dropOff, testId: "stop-drop-off" });
  return rows;
}

/** UNAPPROVED strings (WORDING-PROPOSALS, Dec 10 2026). */
export const STOP_DETAIL_LABELS = {
  description: "About this stop",
  length: "Time here",
  pickup: "Pickup point",
  dropOff: "Drop-off point",
} as const;

export function ReadyMadePlanCardView({ listing }: { listing: BoughtReadyMade | null }) {
  if (!listing) return null;
  const builtBy = builtByLine(listing.builtBy);
  const transport = transportRow(
    listing.transport ? { state: listing.transport.state, where: "between_stops", detail: listing.transport.note, pickupType: listing.transport.pickupType } : null,
  );
  const bullets = listing.goodToKnow ?? [];
  const pets = petsRow(listing.petsWelcome);
  const creditLine = heroCreditLine(listing.heroImageCredit);
  // The one photo rule (`isPhotoUsable`): a credit is an author AND a licence, or the photo is not drawn.
  const candidate = listing.heroImageUrl && listing.heroImageCredit && creditLine
    ? {
        url: listing.heroImageUrl,
        author: listing.heroImageCredit.author,
        source: listing.heroImageCredit.source,
        licence: listing.heroImageCredit.licence,
        sourceUrl: listing.heroImageCredit.sourceUrl,
        licenceUrl: listing.heroImageCredit.licenceUrl,
        display: creditLine,
        creditRequired: true,
      }
    : null;
  const photo = candidate && isPhotoUsable(candidate) ? candidate : null;
  if (!photo && !builtBy && !transport && !pets && bullets.length === 0) return null;

  return (
    <section
      className="overflow-hidden rounded-[8px] border border-[var(--earn-line,#E8E8E2)] bg-white"
      data-testid="ready-made-plan-card"
    >
      {photo ? (
        <figure>
          <img
            src={photo.url}
            alt={listing.title ?? ""}
            className="h-[180px] w-full object-cover sm:h-[240px]"
            data-testid="ready-made-plan-hero"
          />
          <figcaption className="px-4 pt-1.5 text-[12px] leading-[18px] text-muted-foreground" data-testid="ready-made-plan-credit">
            <PhotoCreditLine photo={photo} />
          </figcaption>
        </figure>
      ) : null}
      <div className="space-y-3 px-4 py-4">
        {builtBy ? (
          <p className="text-sm font-semibold text-foreground" data-testid="ready-made-plan-built-by">
            {builtBy}
          </p>
        ) : null}
        {transport || pets || bullets.length ? (
          <div data-testid="ready-made-plan-good-to-know">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{DETAILS_SECTION_TITLES.goodToKnow}</h3>
            {transport ? (
              <dl className="mt-1.5 flex gap-3 text-sm" data-testid="ready-made-plan-transport">
                <dt className="w-[96px] shrink-0 text-muted-foreground">{transport.label}</dt>
                <dd className="min-w-0 text-foreground">
                  {transport.value}
                  {transport.note ? <span className="mt-0.5 block text-xs text-muted-foreground">{transport.note}</span> : null}
                </dd>
              </dl>
            ) : null}
            {pets ? (
              <dl className="mt-1.5 flex gap-3 text-sm" data-testid="ready-made-plan-pets">
                <dt className="w-[96px] shrink-0 text-muted-foreground">{pets.label}</dt>
                <dd className="min-w-0 text-foreground">
                  {pets.value}
                  {pets.note ? <span className="mt-0.5 block text-xs text-muted-foreground">{pets.note}</span> : null}
                </dd>
              </dl>
            ) : null}
            {bullets.length ? (
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground">
                {bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function ReadyMadePlanCard({ tripId }: { tripId: string }) {
  return <ReadyMadePlanCardView listing={useBoughtReadyMade(tripId)} />;
}
