/**
 * V31 - the ONE Details view.
 *
 * 1280: a side sheet, 448px, right edge; a listing or a ready-made trip takes the full page instead. The gallery there is
 * one large photo, two thumbnails and a "+N" tile for the rest. 390: a bottom sheet whose first two actions stay pinned
 * and the rest live under the "..." menu; the gallery is the single photo with arrows and "{n} of {m}".
 *
 * It draws only what the record carries: no photo is no photo block, a credit needs an author AND a licence, and there
 * is no "No description available" anywhere. A description is drawn one <p> per paragraph.
 */
import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { PhotoCreditLine } from "./PhotoCredit";
import { DetailsRowLine } from "./DetailsRows";
import {
  authoredByLine,
  detailsPlaceLine,
  galleryTiles,
  hostLine,
  orderedActions,
  paragraphs,
  photoCounter,
  usablePhotos,
  type DetailsActionKey,
  type DetailsFact,
  type DetailsPhoto,
} from "@/lib/details";
import type { DetailsSection } from "@/lib/details-sections";

/**
 * One section of the board's body: a 15px bold head, then paragraphs, rows, bullets, a source line, links and the
 * section's own control. Every part is optional; an absent part draws nothing (never an empty heading - the builders
 * drop a section that lost every part).
 */
function DetailsSectionBlock({ section }: { section: DetailsSection }) {
  return (
    <section
      className="mt-4 border-t border-[var(--earn-border,#ECE8DF)] pt-3.5"
      data-testid={section.testId ?? "details-section"}
    >
      <h2 className="mb-2 text-[15px] font-bold text-[color:var(--earn-ink,#1F2733)]">{section.title}</h2>
      {(section.paragraphs ?? []).map((para, i) => (
        <p key={`s${i}`} className="mb-1.5 text-[14px] leading-[1.5]" data-testid="details-section-paragraph">
          {para}
        </p>
      ))}
      {(section.rows ?? []).length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {(section.rows ?? []).map((row) => (
            <DetailsRowLine key={`${row.label}:${row.value}`} row={row} />
          ))}
        </div>
      ) : null}
      {(section.bullets ?? []).map((bullet, i) => (
        <p
          key={`b${i}`}
          className="mb-1.5 pl-3.5 text-[14px] leading-[1.5] text-[color:var(--earn-ink,#1F2733)]"
          style={{ textIndent: "-14px" }}
          data-testid="details-section-bullet"
        >
          · {bullet}
        </p>
      ))}
      {section.source ? (
        <p className="mt-1 text-[12px] text-[var(--earn-muted,#6A7480)]" data-testid="details-section-source">
          {section.source}
        </p>
      ) : null}
      {(section.links ?? []).map((link) => (
        <p key={link.href} className="mt-1 text-[14px]">
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
            data-testid={link.testId}
          >
            {link.label}
          </a>
        </p>
      ))}
      {section.footer ? <div className="mt-2">{section.footer}</div> : null}
    </section>
  );
}

/** One gallery in the DOM, never both: the hidden copy would double every photo selector. */
function useWideSheet(): boolean {  const query = "(min-width: 768px)";
  const [wide, setWide] = useState<boolean>(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setWide(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return wide;
}

export function DetailsView({
  open,
  onClose,
  title,
  kind,
  chips,
  subtitle,
  sections,
  layout,
  type,
  neighbourhood,
  city,
  host,
  text,
  teaser,
  photos,
  facts,
  actions,
  author,
  reviewedAt,
  curator,
  organizer,
  fullPage = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /**
   * Board 5 (Dec 9): the teal kind line above the title — Event, Place, Service, Stay, Recommended, Ready-made,
   * Local expert. Absent means the surface draws the older place line instead, unchanged.
   */
  kind?: string | null;
  /** Board 5's fact chips under the title ("Thu, Dec 31 · from 10:40 pm", "Higashiyama", "Free to watch"). */
  chips?: readonly string[] | null;
  /** The one line a profile carries under its name ("Plans your trip with you, start to finish."). */
  subtitle?: string | null;
  /** The view's sections, in board order: Overview, Good to know, Location, Organizer/Provider, Tickets/Booking. */
  sections?: readonly DetailsSection[] | null;
  /**
   * Board 5 draws three shapes: a side sheet (A-D), a centred dialog (E) and a page (F, G). `sheet` is the default;
   * `fullPage` is kept for the surfaces that already pass it.
   */
  layout?: "sheet" | "dialog" | "page";
  /** The place line is built from these three; missing parts drop, no empty separators. */
  type?: string | null;
  neighbourhood?: string | null;
  city?: string | null;
  /** The listing's provider name: drawn as "Hosted by {name}" on the place line, or omitted. */
  host?: string | null;
  text?: string | null;
  /** Short catalogue copy a tile already carries (a gem's teaser lines). Drawn as written, paragraph by paragraph. */
  teaser?: string | null;
  photos?: readonly DetailsPhoto[] | null;
  facts?: readonly DetailsFact[] | null;
  /** One control per action the type actually has; drawn in V27's order. */
  actions: Partial<Record<DetailsActionKey, ReactNode>>;
  author?: { name?: string | null; city?: string | null } | null;
  reviewedAt?: string | Date | null;
  /** A resolved curator, drawn as "Curated by {name}" with the card's own test id; absent means no line at all. */
  curator?: { id: string; name: string } | null;
  /**
   * V31 2b: an event's organizer, drawn with the event page's own line ("Dates and venue from {name}"); absent means
   * no line at all. A link is drawn only when the server supplied one.
   */
  organizer?: { name: string; url?: string | null } | null;
  fullPage?: boolean;
}) {
  const wide = useWideSheet();
  const shape: "sheet" | "dialog" | "page" = layout ?? (fullPage ? "page" : "sheet");
  const gallery = usablePhotos(photos);
  const [index, setIndex] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const teaserParas = paragraphs(teaser);
  const textParas = paragraphs(text);
  const chipList = (chips ?? []).map((chip) => (chip ?? "").trim()).filter(Boolean);
  const sectionList = (sections ?? []).filter(Boolean);
  const ordered = orderedActions(Object.keys(actions) as DetailsActionKey[]);
  // RULED (Leon, 2026-12-05): Book/Get tickets and Share are ALWAYS visible; only Official site
  // may sit under "...". No surface-specific pin/park list can override that.
  const rowKeys = ordered.filter((key) => key !== "officialSite");
  const menuKeys = ordered.filter((key) => key === "officialSite");
  const hasMenu = menuKeys.length > 0;
  const { hero, thumbs, more: extra } = galleryTiles(gallery);
  const [heroFailed, setHeroFailed] = useState(false);
  const current = gallery[Math.min(index, Math.max(gallery.length - 1, 0))] ?? null;
  const byline = authoredByLine(author, reviewedAt);
  const hostPart = hostLine(host);
  const basePlace = detailsPlaceLine(type, neighbourhood, city);
  const place = [basePlace, hostPart].filter(Boolean).join(" · ");

  useEffect(() => {
    if (!open) {
      setIndex(0);
      setMoreOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const thumb = (photo: DetailsPhoto, key: string) => (
    <img key={key} src={photo.url} alt="" data-testid="details-photo-thumb" className="h-full w-full object-cover" />
  );

  return (
    <div className="fixed inset-0 z-50" data-testid="details-view">
      <div className="absolute inset-0 bg-black/35" data-testid="details-backdrop" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-layout={shape}
        className={
          shape === "page"
            ? "absolute inset-0 overflow-x-hidden overflow-y-auto bg-[var(--earn-card,#fff)]"
            : shape === "dialog"
              ? "absolute bottom-0 left-0 right-0 max-h-[92vh] overflow-x-hidden overflow-y-auto rounded-t-2xl bg-[var(--earn-card,#fff)] md:bottom-auto md:left-1/2 md:right-auto md:top-1/2 md:max-h-[88vh] md:w-[min(560px,calc(100vw-48px))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border md:border-[var(--earn-border,#E7E4DD)]"
              : "absolute bottom-0 left-0 right-0 max-h-[92vh] overflow-x-hidden overflow-y-auto rounded-t-2xl bg-[var(--earn-card,#fff)] md:bottom-0 md:left-auto md:right-0 md:top-0 md:h-full md:max-h-none md:w-[448px] md:rounded-none md:rounded-l-2xl"
        }
      >
        {/* A bar of its own: the close control never overlaps a photo. */}
        <div className="flex h-11 items-center justify-end border-b border-[var(--earn-border,#DAD9D1)] px-2">
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            data-testid="details-close"
            className="rounded-full p-1 text-[var(--earn-muted,#6B7280)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 1280: one large photo, two thumbnails, then "+N". 390: the single photo with arrows and the counter.
            No usable photo => NO block at all (never an empty frame). */}
        {hero ? (
          <div data-testid="details-photo-block">
            <>
              {wide ? (
              <div className="relative" data-testid="details-gallery-desktop" style={heroFailed ? { display: "none" } : undefined}>
                {gallery.length === 1 ? (
                  <img src={hero.url} alt={title} className="h-[320px] w-full object-cover" data-testid="details-photo" onError={() => setHeroFailed(true)} />
                ) : (
                  <div className={`grid grid-cols-3 gap-1 ${thumbs.length === 1 ? "grid-rows-1" : "grid-rows-2"}`}>
                    <div className={`relative col-span-2 ${thumbs.length === 1 ? "row-span-1" : "row-span-2"}`} data-testid="details-photo-hero">
                      <img src={hero.url} alt={title} className="h-[280px] w-full object-cover" data-testid="details-photo" onError={() => setHeroFailed(true)} />
                      <span
                        className="absolute left-1/2 top-2 -translate-x-1/2 rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-white"
                        data-testid="details-photo-count-desktop"
                      >
                        {photoCounter(0, gallery.length)}
                      </span>
                    </div>
                    {thumbs.map((photo, i) => (
                      <div
                        key={photo.url + i}
                        className={`relative overflow-hidden ${thumbs.length === 1 ? "row-span-1 h-[280px]" : "h-[138px]"}`}
                      >
                        {thumb(photo, `t${i}`)}
                        {i === 1 && extra > 0 ? (
                          <span
                            className="absolute inset-0 flex items-center justify-center bg-black/45 text-[13px] font-semibold text-white"
                            data-testid="details-gallery-more"
                          >
                            +{extra}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              ) : (
              <div style={heroFailed ? { display: "none" } : undefined} className="relative">
                <img src={hero.url} alt={title} className="h-[220px] w-full object-cover" data-testid="details-photo-mobile" onError={() => setHeroFailed(true)} />
                {gallery.length > 1 ? (
                  <>
                    <button
                      type="button"
                      aria-label="Previous photo"
                      data-testid="details-photo-prev"
                      onClick={() => setIndex((i) => (i - 1 + gallery.length) % gallery.length)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/45 p-1 text-white"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      data-testid="details-photo-next"
                      onClick={() => setIndex((i) => (i + 1) % gallery.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/45 p-1 text-white"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <span
                      className="absolute left-1/2 top-2 -translate-x-1/2 rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-white"
                      data-testid="details-photo-count"
                    >
                      {photoCounter(index, gallery.length)}
                    </span>
                  </>
                ) : null}
              </div>
            )}
              <PhotoCreditLine
                photo={current}
                className="px-4 pb-1 pt-2 text-[12px] text-[var(--earn-muted,#6B7280)]"
              />
            </>
          </div>
        ) : null}

        <div
          className={
            shape === "page"
              ? // Board 5 5b: a page is wider around its content column, and the column stays readable.
                "mx-auto w-full max-w-[720px] space-y-3 p-4 pb-24 md:pb-8 md:pt-6"
              : "space-y-3 p-4 pb-24 md:pb-4"
          }
        >
          {kind ? (
            <p
              className="text-[11px] font-bold uppercase tracking-[0.1em] text-[color:var(--earn-teal-ink,#226B6B)]"
              data-testid="details-kind"
            >
              {kind}
            </p>
          ) : null}
          {place ? (
            <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--earn-muted,#6B7280)]" data-testid="details-place">
              {place}
            </p>
          ) : null}
          <h1 className="text-[22px] font-semibold leading-tight" data-testid="details-title">
            {title}
          </h1>
          {subtitle && subtitle.trim() ? (
            <p className="text-[14px] leading-snug text-[var(--earn-muted,#6A7480)]" data-testid="details-subtitle">
              {subtitle.trim()}
            </p>
          ) : null}
          {chipList.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" data-testid="details-chips">
              {chipList.map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-[var(--earn-border,#E7E4DD)] bg-[var(--earn-ground,#F9F8F5)] px-2.5 py-[3px] text-[12.5px] text-[color:var(--earn-ink,#1F2733)]"
                  data-testid="details-chip"
                >
                  {chip}
                </span>
              ))}
            </div>
          ) : null}
          {byline ? (
            <p className="text-[12px] text-[var(--earn-muted,#6B7280)]" data-testid="details-byline">
              {byline}
            </p>
          ) : null}
          {curator ? (
            <p className="text-[12px] text-[var(--earn-muted,#6B7280)]" data-testid={`gem-curated-by-${curator.id}`}>
              Curated by {curator.name}
            </p>
          ) : null}
          {organizer ? (
            <p className="text-[12px] text-[var(--earn-muted,#6B7280)]" data-testid="details-organizer">
              Dates and venue from{" "}
              {organizer.url ? (
                <a href={organizer.url} target="_blank" rel="nofollow noopener noreferrer" className="font-semibold underline underline-offset-2">
                  {organizer.name}
                </a>
              ) : (
                <span className="font-semibold">{organizer.name}</span>
              )}
            </p>
          ) : null}
          {teaserParas.map((para, i) => (
            <p key={`t${i}`} className="text-[14px] leading-relaxed" data-testid="details-teaser">
              {para}
            </p>
          ))}
          {textParas.map((para, i) => (
            <p key={`p${i}`} className="text-[14px] leading-relaxed" data-testid="details-text">
              {para}
            </p>
          ))}

          {facts && facts.length > 0 ? (
            <ul className="divide-y" data-testid="details-facts">
              {facts.map((f) => (
                <li key={f.label} className="py-2">
                  <p className="text-[13px]">
                    <span className="text-[var(--earn-muted,#6B7280)]">{f.label}: </span>
                    {f.value}
                  </p>
                  {f.source ? (
                    <p className="text-[11px] text-[var(--earn-muted,#6B7280)]">{f.source}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="hidden gap-1.5 md:flex md:flex-row md:flex-wrap md:items-center md:justify-start md:[&_a]:px-2 md:[&_button]:px-2 md:[&_a]:text-[12px] md:[&_button]:text-[12px] [&_a]:w-auto [&_button]:w-auto" data-testid="details-actions-desktop">
            {rowKeys.map((key) => (
              <div key={key} className="shrink-0" data-testid={`details-action-slot-${key}`}>
                {actions[key]}
              </div>
            ))}
            {wide && hasMenu ? (
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                data-testid="details-actions-more-desktop"
                aria-label="More"
                className="h-9 shrink-0 rounded-lg border px-3 text-[18px] leading-none"
                style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
              >
                ⋯
              </button>
            ) : null}
          </div>

          <div
            className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap items-center gap-2 border-t bg-[var(--earn-card,#fff)] p-3 md:hidden"
            data-testid="details-actions-pinned"
          >
            {rowKeys.map((key) => (
              <div key={key} className="flex-none [&_a]:w-auto [&_button]:w-auto" data-testid={`details-action-slot-${key}`}>
                {actions[key]}
              </div>
            ))}
            {!wide && hasMenu ? (
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                data-testid="details-actions-more"
                aria-label="More"
                className="min-h-[44px] rounded-lg border px-3 text-[18px] leading-none"
                style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
              >
                ⋯
              </button>
            ) : null}
          </div>

          {moreOpen && hasMenu ? (
            <div
              className="fixed inset-x-0 bottom-16 z-10 flex flex-col gap-2 bg-[var(--earn-card,#fff)] p-3 [&_a]:w-full [&_button]:w-full [&_a]:justify-start [&_button]:justify-start [&_a]:text-left [&_button]:text-left md:relative md:inset-auto md:bottom-auto md:mt-2"
              data-testid="details-actions-more-list"
            >
              {menuKeys.map((key) => (
                <div key={key} className="w-full" data-testid={`details-action-slot-${key}`}>
                  {actions[key]}
                </div>
              ))}
            </div>
          ) : null}

          {sectionList.map((section) => (
            <DetailsSectionBlock key={section.testId ?? section.title} section={section} />
          ))}
        </div>
      </div>
    </div>
  );
}
