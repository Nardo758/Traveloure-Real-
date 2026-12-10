/**
 * Board 5's action row, once, for every Details view (2026-12-09).
 *
 * The order is fixed by the board and by `DETAILS_ACTION_ORDER`: Add to plan, Ask an expert, Book / Get tickets, Save,
 * Share — and Official site alone under "More" (ruled Leon, 2026-12-05, and re-drawn on board 5). There is no Details
 * button inside Details: this row is what a view offers, and "Details" is how a TRAVELER got here.
 *
 * Book is UNCONDITIONAL. With a link it is a teal fill to the item's own booking page; with no link it is a navy
 * outline that opens the EXISTING expert request — the `expert_queue` rail for an event (the one the events strip
 * already posts) or the ask chooser for everything else — so the action can never dead-end.
 *
 * Save is drawn only for the content types the server's allowlist holds (`SAVED_CONTENT_TYPES`: gem, hotel, activity,
 * service). A Save that the API would refuse is not drawn at all.
 */
import { useState, type ReactNode } from "react";
import { AskExpertButton } from "@/components/ask-expert-button";
import { SaveToggle } from "@/components/SaveToggle";
import { DETAILS_BOOK_CLASS, DETAILS_BOOK_LIVE_CLASS, type DetailsActionKey } from "@/lib/details";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import type { buildSaveItem } from "@/lib/saved-items";

/** The save body `buildSaveItem` produces (its own type, so this file cannot drift from the builder). */
type SaveItemBody = NonNullable<ReturnType<typeof buildSaveItem>>;

const ADD_BTN_STYLE = { backgroundColor: "var(--earn-ink, #1F2737)", color: "#fff" } as const;

/** Where Book goes. A link is the item's own page; a press opens the existing request rail. */
export type DetailsBookAction =
  | { kind: "link"; href: string; label: string }
  | { kind: "press"; label: string; onPress: () => void }
  | { kind: "expert"; label: string; city: string | null; subject: string };

export type DetailsActionInput = {
  /** "gem", "svc", "event"… — every control's test id starts here so a test can name the view it pressed. */
  testIdPrefix: string;
  /**
   * The shipped ids a surface must keep (the Details views that already had them). Absent ⇒ `${testIdPrefix}-<action>`.
   * A surface never invents a second id for a control it already had.
   */
  testIds?: Partial<Record<DetailsActionKey, string>>;
  add?: { onClick: () => void } | null;
  /** A surface's own add control (an event's `EventAddButton` owns its pending/saved state); it wins over `add`. */
  addNode?: ReactNode;
  /** Drawn only when the caller has already resolved an eligible expert (never a dead CTA). */
  ask?: { city: string | null; subject: string; returnTo?: string | null } | null;
  book: DetailsBookAction;
  save?: SaveItemBody | null;
  share: { title: string; url: string };
  /** Official site is the ONE thing the overflow menu may hold. */
  officialUrl?: string | null;
  /**
   * A door only one kind has (an event's "Plan around it", approved Dec 8 and kept inside Details). It is merged in the
   * canonical order, never appended out of it.
   */
  extra?: Partial<Record<DetailsActionKey, ReactNode>>;
};

/** The ONE gallery in the DOM, never both: the hidden copy would double every photo selector. */
export function shareUrl(path: string): string {
  // SSR-safe: a view can be rendered on the server (the tests do exactly that), where there is no window.
  const origin = typeof window !== "undefined" && window.location ? window.location.origin : "";
  return `${origin}${path}`;
}

/** Share, with the shipped popover-free behaviour: the native sheet, else copy, else nothing invented. */
export function DetailsShareButton({ title, url, testId }: { title: string; url: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      data-testid={testId}
      className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
      style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
      onClick={() => {
        if (typeof navigator !== "undefined" && "share" in navigator) {
          void ((navigator as any)).share({ title, url }).catch(() => {});
        } else if (typeof navigator !== "undefined" && (navigator as any).clipboard) {
          void (navigator as any).clipboard
            .writeText(url)
            .then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            })
            .catch(() => {});
        }
      }}
    >
      {copied ? "Link copied" : "Share"}
    </button>
  );
}

/** The Book / Get tickets control in its two looks: teal fill for a live link, navy outline for the request rail. */
export function DetailsBookControl({ book, testId }: { book: DetailsBookAction; testId: string }) {
  if (book.kind === "link") {
    const external = /^https?:\/\//i.test(book.href);
    return (
      <a
        href={book.href}
        data-testid={testId}
        className={DETAILS_BOOK_LIVE_CLASS}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {book.label}
      </a>
    );
  }
  if (book.kind === "expert") {
    // The no-link path IS the existing expert request; the same component, the Book label.
    return (
      <AskExpertButton
        testId={testId}
        city={book.city}
        subject={book.subject}
        label={book.label}
        className={DETAILS_BOOK_CLASS}
      />
    );
  }
  return (
    <button type="button" data-testid={testId} className={DETAILS_BOOK_CLASS} onClick={book.onPress}>
      {book.label}
    </button>
  );
}

/** The whole row, in the board's order. */
export function detailsActions(input: DetailsActionInput): Partial<Record<DetailsActionKey, ReactNode>> {
  const prefix = input.testIdPrefix;
  const id = (key: DetailsActionKey, fallback: string): string => input.testIds?.[key] ?? fallback;
  return {
    ...(input.addNode != null
      ? { add: input.addNode }
      : input.add
        ? {
            add: (
              <button
                type="button"
                data-testid={id("add", `${prefix}-add`)}
                className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white"
                style={ADD_BTN_STYLE}
                onClick={input.add.onClick}
              >
                {PLAN_ACTIONS_COPY.saveToPlan}
              </button>
            ),
          }
        : {}),
    ...(input.ask
      ? {
          ask: (
            <AskExpertButton
              testId={id("ask", `${prefix}-ask`)}
              city={input.ask.city}
              subject={input.ask.subject}
              returnTo={input.ask.returnTo ?? null}
              className={DETAILS_BOOK_CLASS}
            />
          ),
        }
      : {}),
    book: <DetailsBookControl book={input.book} testId={id("book", `${prefix}-book`)} />,
    ...(input.save
      ? {
          save: (
            <SaveToggle
              item={input.save}
              showLabel
              testId={id("save", `${prefix}-save`)}
              className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px]"
            />
          ),
        }
      : {}),
    share: <DetailsShareButton title={input.share.title} url={input.share.url} testId={id("share", `${prefix}-share`)} />,
    ...(input.extra ?? {}),
    ...(input.officialUrl
      ? {
          officialSite: (
            <a
              href={input.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={id("officialSite", `${prefix}-official`)}
              className="block h-9 w-full whitespace-nowrap rounded-lg border px-4 text-left text-[13px] font-medium leading-9"
              style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
            >
              Official site
            </a>
          ),
        }
      : {}),
  };
}
