/**
 * V31 - the ONE Details view. Board 5 (Dec 9) for content; the Dec 10 modals board for the container.
 *
 * A, B, C, D and the recommendation popup are ONE container: a centred 720-wide modal with a fixed 52 header (the kind
 * on the left, the controls on the right) and a scrolling body in board 5's order — gallery and credit, kind, title,
 * facts, action row, then the sections. At 390 the same modal is full screen and slides up: the top bar keeps close on
 * the left and Save / Share / the event-only menu on the right as icons, and the three primaries (Add to plan, Ask an
 * expert, Book or Get tickets) sit in a fixed bottom bar. The body and the bars are flex siblings, so nothing is ever
 * hidden behind a bar. F and G stay pages.
 *
 * It draws only what the record carries: no photo is no photo block, a credit needs an author AND a licence (or a
 * stored display line), and there is no "No description available" anywhere. A description is one <p> per paragraph.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { PhotoCreditLine } from "./PhotoCredit";
import { DetailsGallery } from "./DetailsGallery";
import { DetailsRowLine } from "./DetailsRows";
import { TITLE_FONT } from "@/lib/title-font";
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
 * One section of the board's body: a 15px bold head, then paragraphs, rows, lines, a source line, links and the
 * section's own control. Every part is optional; an absent part draws nothing (the builders drop an empty section).
 * A "line" is a sentence in the flow (board 5's service lists); a "bullet" keeps the board's middle dot (an event's
 * Good to know list).
 */
function DetailsSectionBlock({ section }: { section: DetailsSection }) {
  return (
    <section
      className="!mt-4 border-t border-[var(--earn-border,#ECE8DF)] pt-3.5"
      data-testid={section.testId ?? "details-section"}
    >
      <h2 className="mb-2 text-[15px] font-bold text-[color:var(--earn-ink,#1F2733)]">{section.title}</h2>
      {(section.paragraphs ?? []).map((para, i) => (
        <p key={`s${i}`} className="mb-1.5 text-[14px] leading-[1.5]" data-testid="details-section-paragraph">
          {para}
        </p>
      ))}
      {(section.rows ?? []).length > 0 ? (
        <div className="mb-1.5 flex flex-col gap-1.5">
          {(section.rows ?? []).map((row) => (
            <DetailsRowLine key={`${row.label}:${row.value}`} row={row} />
          ))}
        </div>
      ) : null}
      {section.bulletList && (section.bullets ?? []).length > 0 ? (
        <ul className="mb-1.5 list-disc space-y-1 pl-[18px] text-[14px] leading-[1.5] text-[color:var(--earn-ink,#1F2733)]" data-testid="details-section-bullet-list">
          {(section.bullets ?? []).map((bullet, i) => (
            <li key={`b${i}`} data-testid="details-section-bullet">
              {bullet}
            </li>
          ))}
        </ul>
      ) : null}
      {(section.bulletList ? [] : section.bullets ?? []).map((bullet, i) => (
        <p
          key={`b${i}`}
          className="mb-1.5 pl-3.5 text-[14px] leading-[1.5] text-[color:var(--earn-ink,#1F2733)]"
          style={{ textIndent: "-14px" }}
          data-testid="details-section-bullet"
        >
          · {bullet}
        </p>
      ))}
      {(section.lines ?? []).map((line, i) => (
        <p
          key={`l${i}`}
          className="mb-1.5 text-[14px] leading-[1.5] text-[color:var(--earn-ink,#1F2733)]"
          data-testid="details-section-line"
        >
          {line}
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
function useWideSheet(): boolean {
  const query = "(min-width: 768px)";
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
  photosSlot,
  avatarUrl,
  avatarFallback = false,
  notice,
  facts,
  actions,
  topIcons,
  author,
  reviewedAt,
  curator,
  organizer,
  belowFacts = null,
  fullPage = false,
  galleryFirst = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /**
   * Board 5: the teal kind line above the title — Event, Place, Service, Stay, Activity, Recommended, Ready-made,
   * Local expert. The same word is the modal header's label.
   */
  kind?: string | null;
  /** Board 5's fact chips under the title ("Thu, Dec 31 · from 10:40 pm", "Higashiyama", "Free to watch"). */
  chips?: readonly string[] | null;
  /** The one line a profile carries under its name ("Plans your trip with you, start to finish."). */
  subtitle?: string | null;
  /** The view's sections, in board order: Overview, Good to know, Location, Organizer/Provider, Tickets/Booking. */
  sections?: readonly DetailsSection[] | null;
  /**
   * `modal` (A-D and the recommendation popup): the centred 720 popup, full screen at 390. `page` (F, G): the whole
   * surface. `sheet` and `dialog` are accepted as older names for `modal` so no caller has to change twice.
   * `profile` (G on its real route): ONE white card in the page's own flow, under the app's normal top bar. It is not
   * a dialog: no modal bar, no close, no fixed footer, no scroll lock.
   */
  layout?: "modal" | "page" | "profile" | "sheet" | "dialog";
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
  /** A photo block that belongs in the body, after the title (an expert's own photos), instead of the top gallery. */
  photosSlot?: ReactNode;
  /** The small round portrait an expert profile draws above its kind line. */
  avatarUrl?: string | null;
  /** A profile always draws the 72px circle: the portrait when there is one, else a plain beige disc with no text. */
  avatarFallback?: boolean;
  /** A profile's one slim grey line under its chips (an expert who is away, or not taking requests yet). */
  notice?: ReactNode;
  facts?: readonly DetailsFact[] | null;
  /**
   * A block drawn under the facts and above the action row (an event's Interested control). Absent draws nothing, so
   * a view that passes none reads exactly as it did before the prop existed.
   */
  belowFacts?: ReactNode;
  /** One control per action the type actually has; drawn in V27's order. */
  actions: Partial<Record<DetailsActionKey, ReactNode>>;
  /**
   * The two controls the 390 top bar draws as icons (Save, Share). They are the SAME components as the row's, so the
   * behaviour cannot fork; only their shape differs.
   */
  topIcons?: Partial<Record<"save" | "share", ReactNode>>;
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
  /** A profile card that leads with its gallery and credit (board 5 F, the ready-made page) instead of an identity block. */
  galleryFirst?: boolean;
}) {
  const wide = useWideSheet();
  const shape: "modal" | "page" = (layout ?? (fullPage ? "page" : "modal")) === "page" ? "page" : "modal";
  const page = shape === "page";
  const profile = layout === "profile";
  const gallery = usablePhotos(photos);
  const [index, setIndex] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const teaserParas = paragraphs(teaser);
  const textParas = paragraphs(text);
  const chipList = (chips ?? []).map((chip) => (chip ?? "").trim()).filter(Boolean);
  const sectionList = (sections ?? []).filter(Boolean);
  const ordered = orderedActions(Object.keys(actions) as DetailsActionKey[]);
  // RULED (Leon, 2026-12-05): Book/Get tickets and Share are ALWAYS visible; only Official site
  // may sit under "...". Dec 10: that menu is an event's alone — no other view passes one.
  const rowKeys = ordered.filter((key) => key !== "officialSite");
  const menuKeys = ordered.filter((key) => key === "officialSite");
  const hasMenu = menuKeys.length > 0;
  // The 390 bottom bar carries the three primaries; Save, Share and the menu live in the top bar.
  const barKeys = rowKeys.filter((key) => key === "add" || key === "ask" || key === "book" || key === "tickets");
  const hasTopIcons = Boolean(topIcons?.save || topIcons?.share || hasMenu);
  const { hero, thumbs, more: extra } = galleryTiles(gallery);
  const [heroFailed, setHeroFailed] = useState(false);
  const current = gallery[Math.min(index, Math.max(gallery.length - 1, 0))] ?? null;
  const byline = authoredByLine(author, reviewedAt);
  const hostPart = hostLine(host);
  const basePlace = detailsPlaceLine(type, neighbourhood, city);
  const place = [basePlace, hostPart].filter(Boolean).join(" · ");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) {
      setIndex(0);
      setMoreOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || profile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, profile]);

  // The Dec 10 board: focus moves into the popup on open and back to the Details button on close, and the page behind
  // does not scroll while it is up.
  useEffect(() => {
    if (!open || profile || typeof document === "undefined") return;
    returnFocusRef.current = document.activeElement;
    dialogRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      const back = returnFocusRef.current as HTMLElement | null;
      if (back && typeof back.focus === "function") back.focus();
    };
  }, [open, profile]);

  if (!open) return null;

  const thumb = (photo: DetailsPhoto, key: string) => (
    <img key={key} src={photo.url} alt="" data-testid="details-photo-thumb" className="h-full w-full object-cover" />
  );

  /** The icon controls the 390 top bar draws. Same components, icon shape, real labels for a screen reader. */
  const iconButtonClass =
    "inline-flex h-11 w-11 items-center justify-center rounded-full text-[color:var(--earn-navy,#1E3A5F)] [&_button]:inline-flex [&_button]:h-11 [&_button]:w-11 [&_button]:items-center [&_button]:justify-center [&_button]:rounded-full [&_button]:border-0 [&_button]:bg-transparent [&_button]:p-0 [&_svg]:h-5 [&_svg]:w-5";

  const closedBar = (
    <>
      {barKeys.map((key) => (
        <div
          key={key}
          className="min-w-0 flex-1 [&_a]:w-full [&_button]:w-full [&_a]:justify-center [&_button]:justify-center md:flex-none md:[&_a]:w-auto md:[&_button]:w-auto"
          data-testid={`details-action-slot-${key}`}
        >
          {actions[key]}
        </div>
      ))}
    </>
  );

  if (profile) {
    // Board 5 G on the expert's own route: identity, the ONE button, the shared gallery, then the ruled sections.
    return (
      <article
        aria-label={title}
        data-testid="details-view"
        data-layout="profile"
        className="relative border-y border-[var(--earn-border,#E7E4DD)] bg-[var(--earn-card,#fff)] px-4 py-5 md:rounded-2xl md:border md:p-5"
      >
        {topIcons?.save || topIcons?.share ? (
          <div
            className={galleryFirst ? "-mr-2 -mt-2 mb-1 flex items-center justify-end" : "absolute right-3 top-3 flex items-center gap-1"}
            data-testid="details-top-icons"
          >
            {topIcons?.save ? (
              <span className={iconButtonClass} data-testid="details-top-save">
                {topIcons.save}
              </span>
            ) : null}
            {topIcons?.share ? (
              <span className={iconButtonClass} data-testid="details-top-share">
                {topIcons.share}
              </span>
            ) : null}
          </div>
        ) : null}
        {galleryFirst && gallery.length > 0 && !heroFailed ? (
          <div className="mb-3.5" data-testid="details-gallery-first">
            <DetailsGallery
              photos={photos}
              index={index}
              onIndex={setIndex}
              title={title}
              failed={heroFailed}
              onFail={() => setHeroFailed(true)}
              wide={wide}
              padded={false}
              creditSpace={false}
            />
          </div>
        ) : null}
        <div className="space-y-3">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt=""
              className="h-[72px] w-[72px] rounded-full object-cover"
              data-testid="details-avatar"
            />
          ) : avatarFallback ? (
            <div
              aria-hidden="true"
              className="h-[72px] w-[72px] rounded-full bg-[#ECE8E1]"
              data-testid="details-avatar-fallback"
            />
          ) : null}
          {kind ? (
            <p
              className="text-[11px] font-bold uppercase tracking-[0.1em] text-[color:var(--earn-teal-ink,#226B6B)]"
              data-testid="details-kind"
            >
              {kind}
            </p>
          ) : null}
          <h1
            className="text-[26px] font-semibold leading-[1.2] text-[color:var(--earn-navy)]"
            style={{ fontFamily: TITLE_FONT }}
            data-testid="details-title"
          >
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
          {notice ? (
            <p className="text-[12.5px] leading-snug text-[var(--earn-muted,#6A7480)]" data-testid="details-notice">
              {notice}
            </p>
          ) : null}
          {belowFacts}
          {rowKeys.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1" data-testid="details-actions-desktop">
              {rowKeys.map((key) => (
                <div key={key} className="shrink-0" data-testid={`details-action-slot-${key}`}>
                  {actions[key]}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        {/* The SAME gallery as every other view, after the identity block. No photo draws no block and no empty box. */}
        {!galleryFirst && gallery.length > 0 && !heroFailed ? (
          <div className="mt-5">
            <DetailsGallery
              photos={photos}
              index={index}
              onIndex={setIndex}
              title={title}
              failed={heroFailed}
              onFail={() => setHeroFailed(true)}
              wide={wide}
              padded={false}
              creditSpace={false}
              tiles
            />
          </div>
        ) : null}
        {sectionList.map((section) => (
          <DetailsSectionBlock key={section.testId ?? section.title} section={section} />
        ))}
      </article>
    );
  }

  return (
    <div className="fixed inset-0 z-50" data-testid="details-view">
      <div
        className="absolute inset-0 hidden bg-[rgba(20,30,45,.55)] md:block"
        data-testid="details-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      {page ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-layout="page"
          ref={dialogRef}
          tabIndex={-1}
          className="absolute inset-0 overflow-x-hidden overflow-y-auto bg-[var(--earn-card,#fff)] outline-none"
        >
          <div className="mx-auto w-full max-w-[720px] space-y-3 px-6 pb-12 pt-5">
            {/* A page keeps the shared gallery too (board 5 F): the same component, above the kind line. */}
            <DetailsGallery
              photos={photos}
              index={index}
              onIndex={setIndex}
              title={title}
              failed={heroFailed}
              onFail={() => setHeroFailed(true)}
              wide={wide}
              padded={false}
            />
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                className="h-[72px] w-[72px] rounded-full object-cover"
                data-testid="details-avatar"
              />
            ) : null}
            {kind ? (
              <p
                className="text-[11px] font-bold uppercase tracking-[0.1em] text-[color:var(--earn-teal-ink,#226B6B)]"
                data-testid="details-kind"
              >
                {kind}
              </p>
            ) : null}
            <h1
              className="text-[26px] font-semibold leading-[1.2] text-[color:var(--earn-navy)]"
              style={{ fontFamily: TITLE_FONT }}
              data-testid="details-title"
            >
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
            {photosSlot ? <div data-testid="details-photos-slot">{photosSlot}</div> : null}
            {belowFacts}
            <div className="flex flex-wrap items-center gap-1.5" data-testid="details-actions-desktop">
              {rowKeys.map((key) => (
                <div key={key} className="shrink-0" data-testid={`details-action-slot-${key}`}>
                  {actions[key]}
                </div>
              ))}
            </div>
            {sectionList.map((section) => (
              <DetailsSectionBlock key={section.testId ?? section.title} section={section} />
            ))}
          </div>
        </div>
      ) : (
        <div className="absolute inset-0 flex items-stretch justify-center md:items-start md:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            data-layout="modal"
            ref={dialogRef}
            tabIndex={-1}
            className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--earn-card,#fff)] outline-none [animation:details-modal-sheet-up_220ms_ease-out] md:mt-6 md:h-auto md:max-h-[calc(100vh-96px)] md:w-[720px] md:rounded-2xl md:shadow-[0_24px_60px_rgba(20,30,45,.35)] md:[animation:details-modal-rise_160ms_ease-out]"
          >
            {/* A 52 bar on top, the SAME at both widths (owner ruling, Dec 10 2026): the kind label on the left, then
                heart, share, the event-only menu and close on the right. Close is top-right everywhere. */}
            <div
              className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[#ECE8DF] pl-6 pr-3"
              data-testid="details-topbar"
            >
              {/* Owner ruling, Dec 10 2026: the PHONE header is the desktop header - the kind label on the left, then
                  heart, share, the event menu and close on the right. Close is top-right at every width, so nothing
                  sits where a thumb reaches first but at the far corner, like every other sheet. */}
              <span
                className="truncate text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--earn-muted,#6A7480)]"
                data-testid="details-modal-kind"
              >
                {kind ?? ""}
              </span>
              <div className="flex items-center">
                {/* Save, Share and the event-only menu are header icons at EVERY width (owner ruled Dec 10, board note
                    (c)): the modal's actions live in the fixed footer, never in the body. */}
                <span className="flex items-center" data-testid="details-top-icons">
                  {topIcons?.save ? (
                    <span className={iconButtonClass} data-testid="details-top-save">
                      {topIcons.save}
                    </span>
                  ) : null}
                  {topIcons?.share ? (
                    <span className={iconButtonClass} data-testid="details-top-share">
                      {topIcons.share}
                    </span>
                  ) : null}
                  {hasMenu ? (
                    <button
                      type="button"
                      onClick={() => setMoreOpen((v) => !v)}
                      data-testid="details-actions-more"
                      aria-label="More"
                      aria-expanded={moreOpen}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[18px] leading-none text-[color:var(--earn-navy,#1E3A5F)]"
                    >
                      ⋯
                    </button>
                  ) : null}
                </span>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={onClose}
                  data-testid="details-close"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[color:var(--earn-navy,#1E3A5F)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* The overflow menu opens from the header and floats over the body, anchored under the bar. It holds
                Official site and nothing else, and an event is the only kind that has one. */}
            {moreOpen && hasMenu ? (
              <div
                className="absolute right-2 top-[54px] z-20 flex w-[220px] flex-col gap-2 rounded-xl border border-[var(--earn-border,#E7E4DD)] bg-[var(--earn-card,#fff)] p-2 shadow-[0_12px_32px_rgba(20,30,45,.18)] [&_a]:w-full [&_button]:w-full [&_a]:justify-start [&_button]:justify-start [&_a]:text-left [&_button]:text-left"
                data-testid="details-actions-more-list"
              >
                {menuKeys.map((key) => (
                  <div key={key} className="w-full" data-testid={`details-action-slot-${key}`}>
                    {actions[key]}
                  </div>
                ))}
              </div>
            ) : null}

            {/* The body scrolls; the bars are its siblings, so nothing is ever hidden under one. */}
            <div className="flex-1 overflow-x-hidden overflow-y-auto" data-testid="details-body">
              {/* ONE shared gallery (DetailsGallery): hero + two thumbnails + "+n" at 1280, arrows and a counter at
                  390, each photo with its own credit line. No usable photo means NO block at all. */}
              <DetailsGallery
                photos={photos}
                index={index}
                onIndex={setIndex}
                title={title}
                failed={heroFailed}
                onFail={() => setHeroFailed(true)}
                wide={wide}
              />

              {/* The board's gaps: 14 from the credit to the title, 10 from the title to the chips, 16 to a section. */}
              <div className="space-y-3 px-6 pb-6 pt-3.5">
                {/* No eyebrow above the title at ANY width (owner ruling, Dec 10 2026): the header names the kind, so the
                    label is drawn once. A PAGE (ready-made, expert) has no header and keeps its own kind line below. */}
                {place ? (
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--earn-muted,#6A7480)]" data-testid="details-place">
                    {place}
                  </p>
                ) : null}
                <h1
                  className="text-[26px] font-semibold leading-[1.2] text-[color:var(--earn-navy)]"
                  style={{ fontFamily: TITLE_FONT }}
                  data-testid="details-title"
                >
                  {title}
                </h1>
                {subtitle && subtitle.trim() ? (
                  <p className="text-[14px] leading-snug text-[var(--earn-muted,#6A7480)]" data-testid="details-subtitle">
                    {subtitle.trim()}
                  </p>
                ) : null}
                {chipList.length > 0 ? (
                  <div className="!mt-2.5 flex flex-wrap gap-1.5" data-testid="details-chips">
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
                {photosSlot ? <div data-testid="details-photos-slot">{photosSlot}</div> : null}
                {byline ? (
                  <p className="text-[12px] text-[var(--earn-muted,#6A7480)]" data-testid="details-byline">
                    {byline}
                  </p>
                ) : null}
                {curator ? (
                  <p className="text-[12px] text-[var(--earn-muted,#6A7480)]" data-testid={`gem-curated-by-${curator.id}`}>
                    Curated by {curator.name}
                  </p>
                ) : null}
                {organizer ? (
                  <p className="text-[12px] text-[var(--earn-muted,#6A7480)]" data-testid="details-organizer">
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
                          <span className="text-[var(--earn-muted,#6A7480)]">{f.label}: </span>
                          {f.value}
                        </p>
                        {f.source ? (
                          <p className="text-[11px] text-[var(--earn-muted,#6A7480)]">{f.source}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {belowFacts}

                {sectionList.map((section) => (
                  <DetailsSectionBlock key={section.testId ?? section.title} section={section} />
                ))}
              </div>
            </div>

            {/* The three primaries stay put at the bottom, at every width (owner ruled Dec 10, board note (c): the
                720 modal keeps its actions in a fixed footer, as 390 does). Flex siblings, so the body never hides
                behind it — no padding is needed to keep the last line clear. */}
            <div
              className="flex shrink-0 items-stretch gap-2 border-t border-[#E7E4DD] bg-[var(--earn-card,#fff)] px-6 py-2.5 md:justify-end"
              data-testid="details-actions-pinned"
            >
              {closedBar}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
