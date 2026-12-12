/**
 * R3 U9 - the stop sheet. A right-side panel at 1280, a bottom sheet at 390, as V5 v2 draws the phone.
 *
 * Ruled cut (Leon, Nov 27 2026): header (with the origin chip and, when locked, "Pinned to {day}"), the facts each with
 * their source and checked date, the owner-only "Keep this where it is" switch, the existing ask door, and the
 * "asked" note. No backup, no Ideas, no host, no booking control.
 *
 * SUPERSEDED IN PART (Leon, Dec 11 2026): the sheet now shows the stop's licensed cover photo with its credit (a click
 * opens it full size), the hours ("Hours not checked yet" when none are stored), the price, whether pickup or transport
 * is included, the description and duration, and a link to OUR OWN Details page. External and official-site links stay
 * off. All of it is read live from the stop's source row (`stop.sourceDetails`); a stop typed by hand has none.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { X } from "lucide-react";
import { PhotoCreditLine } from "@/components/details/PhotoCredit";
import { STOP_SOURCE_COPY, hoursNotChecked, stopCoverPhoto, stopDetailsPath, stopDurationLabel, stopPriceLabel, stopSourceOf, stopTransportLines } from "@/lib/r3-stop-source";
import { BOARD_CELL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { itemOriginChip } from "@/lib/item-origin";
import { stopStateTagLabel } from "@/lib/r3-stop-state";
import { sheetFactLines } from "@/lib/place-facts";
import { ItemAskLocalPanel } from "@/components/plan/ItemAskLocalPanel";
import { ASK_EXPERT_COPY } from "@/lib/ask-expert-copy";
import { useToast } from "@/hooks/use-toast";

function pinnedTag(dayLabel: string | null): string | null {
  return dayLabel ? `Pinned to ${dayLabel}` : null;
}

export function StopSheet({
  open,
  tripId,
  stop,
  state,
  dayLabel,
  timeZone,
  role,
  placeFacts,
  askOpen,
  canAsk,
  returnFocusTo,
  onAskOpen,
  onAskClose,
  onClose,
  onLockedChange,
}: {
  open: boolean;
  tripId: string;
  stop: any;
  state?: "asked" | "quote" | "booked" | null;
  dayLabel: string | null;
  timeZone: string | null | undefined;
  role: string | null | undefined;
  placeFacts: readonly any[] | undefined;
  askOpen: boolean;
  canAsk: boolean;
  returnFocusTo?: HTMLElement | null;
  onAskOpen: () => void;
  onAskClose: () => void;
  onClose: () => void;
  onLockedChange?: (locked: boolean) => void;
}) {
  const { toast } = useToast();
  const [locked, setLocked] = useState<boolean>(!!stop?.locked);
  const [busy, setBusy] = useState(false);
  const [lightbox, setLightbox] = useState(false);

  useEffect(() => {
    setLocked(!!stop?.locked);
    setLightbox(false);
    setAskOpen(false);
  }, [stop?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        // Escape closes the photo first, then the sheet.
        if (lightbox) setLightbox(false);
        else onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, lightbox]);

  const setAskOpen = (v: boolean) => {
    if (v) onAskOpen();
    else onAskClose();
  };

  if (!open) return null;

  const source = stopSourceOf(stop);
  const cover = stopCoverPhoto(stop);
  const priceLabel = stopPriceLabel(source?.price);
  // The source's own price is the one shown; a stored price fact is not drawn beside it.
  const facts = sheetFactLines(placeFacts, timeZone).filter((f: any) => !(priceLabel && f.label === STOP_SOURCE_COPY.priceLabel));
  const noHours = hoursNotChecked(facts);
  const transportLines = stopTransportLines(source?.transport);
  const duration = stopDurationLabel(source);
  const description = (source?.description ?? "").trim();
  const detailsPath = stopDetailsPath(stop);
  const stopName = String(stop?.name ?? stop?.title ?? "Stop");
  const row = (label: string, value: React.ReactNode, testId: string) => (
    <li data-testid={testId}>
      <p className="text-[13px]" style={{ color: BOARD_INK }}>
        <span className="text-muted-foreground">{label}: </span>
        {value}
      </p>
    </li>
  );
  const chip = itemOriginChip(stop?.origin);
  const pinned = stop?.locked ? pinnedTag(dayLabel) : null;
  const isOwner = role === "owner";
  const time = String(stop?.startTime ?? "").slice(0, 5);

  const toggleLock = async () => {
    if (busy) return;
    const next = !locked;
    setBusy(true);
    setLocked(next);
    try {
      const res = await fetch(
        `/api/trips/${encodeURIComponent(tripId)}/itinerary-items/${encodeURIComponent(String(stop?.id ?? ""))}/lock`,
        {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ locked: next }),
        },
      );
      if (!res.ok) throw new Error(String(res.status));
      onLockedChange?.(next);
    } catch (err: any) {
      // The switch snaps back and says why; a silent snap-back reads as a broken control.
      setLocked(!next);
      // The stamped sentence only; the raw error goes to the console, never into the toast.
      console.error("[r3-stop-keep]", err);
      toast({ title: "Couldn't change that. Try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="r3-stop-sheet">
      <div
        className="absolute inset-0 bg-black/30"
        data-testid="r3-stop-sheet-backdrop"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={String(stop?.name ?? "Stop")}
        data-sheet="stop"
        className="absolute bottom-0 left-0 right-0 max-h-[88vh] overflow-y-auto rounded-t-2xl border p-4 shadow-xl md:bottom-auto md:left-auto md:right-0 md:top-0 md:h-full md:max-h-none md:w-[420px] md:rounded-none md:rounded-l-2xl"
        style={{ backgroundColor: BOARD_CELL, borderColor: BOARD_LINE }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground" data-testid="r3-sheet-time">
              {dayLabel ? `${dayLabel} \u00b7 ${time}` : time}
            </p>
            <p className="text-[16px] font-semibold leading-snug" style={{ color: BOARD_INK }} data-testid="r3-sheet-name">
              {String(stop?.name ?? stop?.title ?? "Stop")}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {/* The board card already tags a booked stop; the sheet said nothing, so a traveler who opened it
                  could not tell. The word comes from `stopStateTagLabel`, the one tag vocabulary, never restated. */}
              {state === "booked" ? (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px]"
                  style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }}
                  data-testid="r3-sheet-state"
                  data-state={state}
                >
                  {stopStateTagLabel(state)}
                </span>
              ) : null}
              {chip ? (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px]"
                  style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }}
                  data-testid="r3-sheet-origin"
                >
                  {chip.label}
                </span>
              ) : null}
              {pinned ? (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px]"
                  style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }}
                  data-testid="r3-sheet-pinned"
                >
                  {pinned}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1 text-muted-foreground"
            data-testid="r3-sheet-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {cover ? (
          <figure className="mt-3" data-testid="r3-sheet-cover">
            <button
              type="button"
              aria-label={STOP_SOURCE_COPY.viewPhoto}
              className="block w-full overflow-hidden rounded-xl"
              onClick={() => setLightbox(true)}
              data-testid="r3-sheet-cover-open"
            >
              <img src={cover.url} alt={stopName} className="h-44 w-full object-cover" loading="lazy" />
            </button>
            <figcaption className="mt-1 text-[11px] text-muted-foreground" data-testid="r3-sheet-cover-credit">
              <PhotoCreditLine photo={cover} />
            </figcaption>
          </figure>
        ) : null}

        {state === "asked" ? (
          <p className="mt-2 text-[12px] text-muted-foreground" data-testid="r3-sheet-asked-note">
            The host accepts first. Nothing is charged until then.
          </p>
        ) : null}

        <ul className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: BOARD_LINE }} data-testid="r3-sheet-facts">
          {noHours ? (
            <li data-testid="r3-sheet-hours-unchecked">
              <p className="text-[13px] text-muted-foreground">{STOP_SOURCE_COPY.hoursNotChecked}</p>
            </li>
          ) : null}
          {facts.map((f: any) => (
            <li key={f.label} data-testid="r3-sheet-fact">
              <p className="text-[13px]" style={{ color: BOARD_INK }}>
                <span className="text-muted-foreground">{f.label}: </span>
                {f.text}
              </p>
              <p className="text-[11px] text-muted-foreground">{f.source}</p>
            </li>
          ))}
          {priceLabel ? row(STOP_SOURCE_COPY.priceLabel, priceLabel, "r3-sheet-price") : null}
          {transportLines.length > 0 ? (
            <li data-testid="r3-sheet-transport">
              <p className="text-[13px] text-muted-foreground">{STOP_SOURCE_COPY.transportLabel}</p>
              {transportLines.map((line) => (
                <p key={line} className="text-[13px]" style={{ color: BOARD_INK }}>
                  {line}
                </p>
              ))}
            </li>
          ) : null}
          {duration ? row(STOP_SOURCE_COPY.durationLabel, duration, "r3-sheet-duration") : null}
          {description ? (
            <li data-testid="r3-sheet-description">
              <p className="text-[13px] text-muted-foreground">{STOP_SOURCE_COPY.aboutLabel}</p>
              <p className="whitespace-pre-line text-[13px]" style={{ color: BOARD_INK }}>
                {description}
              </p>
            </li>
          ) : null}
        </ul>

        {detailsPath ? (
          <Link
            href={detailsPath}
            className="mt-3 inline-flex min-h-11 items-center rounded-lg border px-4 text-[13px] font-semibold"
            style={{ borderColor: BOARD_TEXT, color: BOARD_TEXT }}
            data-testid="r3-sheet-details-link"
          >
            {STOP_SOURCE_COPY.viewDetails}
          </Link>
        ) : null}

        {isOwner ? (
          <div className="mt-3 border-t pt-3" style={{ borderColor: BOARD_LINE }}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium" style={{ color: BOARD_INK }} data-testid="r3-sheet-keep-label">
                Keep this where it is
              </span>
              <span className="flex items-center gap-2">
                <span className="text-[12px] text-muted-foreground" data-testid="r3-sheet-keep-state">
                  {locked ? "On" : "Off"}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={locked}
                  aria-label="Keep this where it is"
                  disabled={busy}
                  onClick={toggleLock}
                  className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60"
                  style={{ backgroundColor: locked ? BOARD_INK : BOARD_LINE }}
                  data-testid="r3-sheet-keep-switch"
                >
                  <span
                    className="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform"
                    style={{ transform: locked ? "translateX(24px)" : "translateX(4px)" }}
                  />
                </button>
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">Optimize and redrafts won't move or remove it</p>
          </div>
        ) : null}

        {canAsk ? (
        <div className="mt-3 border-t pt-3" style={{ borderColor: BOARD_LINE }}>
          <button
            type="button"
            className="w-full rounded-lg border px-3 py-2 text-left text-[13px] font-medium"
            style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
            onClick={() => setAskOpen(true)}
            data-testid="r3-sheet-ask"
          >
            {ASK_EXPERT_COPY.button}
          </button>
          {askOpen ? (
            <div className="mt-2" data-testid="r3-sheet-ask-panel">
              <ItemAskLocalPanel
                tripId={tripId}
                itemId={String(stop?.id ?? "")}
                onClose={() => setAskOpen(false)}
              />
            </div>
          ) : null}
        </div>
        ) : null}
      </div>
      {lightbox && cover && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={stopName}
              className="fixed inset-0 z-[70] flex flex-col bg-black p-4"
              onClick={() => setLightbox(false)}
              data-testid="r3-photo-lightbox"
            >
              <div className="flex justify-end">
                <button
                  type="button"
                  aria-label={STOP_SOURCE_COPY.closePhoto}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white"
                  onClick={() => setLightbox(false)}
                  data-testid="r3-photo-lightbox-close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <img
                  src={cover.url}
                  alt={stopName}
                  className="max-h-full max-w-full rounded-lg object-contain"
                  onClick={(e) => e.stopPropagation()}
                  data-testid="r3-photo-lightbox-image"
                />
              </div>
              {/* A div, not a p: `PhotoCreditLine` renders its own <p>, and a <p> inside a <p> is the
                  validateDOMNesting error React logged every time the full-size photo opened. */}
              <div className="mt-2 text-center text-[12px] text-white/80" onClick={(e) => e.stopPropagation()} data-testid="r3-photo-lightbox-credit">
                <PhotoCreditLine photo={cover} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
