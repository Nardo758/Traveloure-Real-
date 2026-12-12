/**
 * Board 5's action row, once, for every Details view (2026-12-09), plus the Dec 10 split into three places.
 *
 * The order is fixed by the board and by `DETAILS_ACTION_ORDER`: Add to plan, Ask an expert, Book / Get tickets, Save,
 * Share — and Official site alone under "More" (ruled Leon, 2026-12-05, re-drawn on board 5). There is no Details button
 * inside Details.
 *
 * WHERE EACH ONE DRAWS (Dec 10 modals board):
 *   desktop  the five-action row in the body, with "More" beside it on an event only
 *   390      Add / Ask / Book in the fixed bottom bar; Save and Share as top-bar icons; "More" as a top-bar icon
 * So the set returns the row's nodes AND the two icon nodes — the SAME components, so behaviour cannot fork.
 *
 * Book is UNCONDITIONAL. With a link it is a teal fill to the item's own booking page; with no link it is a navy
 * outline that opens the EXISTING expert request — the `expert_queue` rail for an event (the one the events strip
 * already posts) or the ask chooser for everything else — so the action can never dead-end.
 *
 * Save is drawn only for the content types the server's allowlist holds (`SAVED_CONTENT_TYPES`). A Save the API would
 * refuse is not drawn at all.
 */
import { useState, type ReactNode } from "react";
import { Share2, Ellipsis } from "lucide-react";
import { AskExpertButton } from "@/components/ask-expert-button";
import { SaveToggle } from "@/components/SaveToggle";
import { DETAILS_BOOK_CLASS, DETAILS_BOOK_LIVE_CLASS, type DetailsActionKey } from "@/lib/details";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import type { buildSaveItem } from "@/lib/saved-items";

/** The save body `buildSaveItem` produces (its own type, so this file cannot drift from the builder). */
type SaveItemBody = NonNullable<ReturnType<typeof buildSaveItem>>;

/** Add to plan is the navy fill on every view (Dec 10, fix 2). */
const ADD_FILL = "bg-[var(--earn-navy,#1E3A5F)] text-white border-[color:var(--earn-navy,#1E3A5F)]";

/**
 * Where Book goes: the item's own link, or a surface's own press. Book never opens the expert request (Leon, Dec 10):
 * an item with no booking link draws no Book at all.
 */
export type DetailsBookAction =
  | { kind: "link"; href: string; label: string }
  | { kind: "press"; label: string; onPress: () => void; /** A Book that buys here (the ready-made page) takes the filled Book style. */ live?: boolean; disabled?: boolean };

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
  /**
   * Where Book goes. ABSENT means the item has NO booking path at all (a gem whose own copy says "No booking is needed
   * to visit."): no Book is drawn anywhere then, neither in the bar nor in the row (owner ruling, Dec 10 2026).
   */
  book?: DetailsBookAction | null;
  save?: SaveItemBody | null;
  /** ABSENT or null means the item names no page of ours to share (a partner event): no Share is drawn anywhere. */
  share?: { title: string; url: string } | null;
  /** Official site is the ONE thing the overflow menu may hold, and an event is the only kind that has one. */
  officialUrl?: string | null;
  /**
   * A door only one kind has (an event's "Plan around it", approved Dec 8 and kept inside Details). It is merged in the
   * canonical order, never appended out of it.
   */
  extra?: Partial<Record<DetailsActionKey, ReactNode>>;
};

/** A share link's absolute form. SSR-safe: the views render on the server in tests, where there is no window. */
export function shareUrl(path: string): string {
  const origin = typeof window !== "undefined" && window.location ? window.location.origin : "";
  return `${origin}${path}`;
}

/** Share, with the shipped popover-free behaviour: the native sheet, else copy, else nothing invented. */
export function DetailsShareButton({
  title,
  url,
  testId,
  iconOnly = false,
}: {
  title: string;
  url: string;
  testId: string;
  /** The 390 top bar draws it as an icon; the words become the control's label. */
  iconOnly?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const press = () => {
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
  };
  if (iconOnly) {
    return (
      <button type="button" data-testid={testId} aria-label="Share" title="Share" onClick={press}>
        <Share2 aria-hidden="true" />
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
      style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
      onClick={press}
    >
      {copied ? "Link copied" : "Share"}
    </button>
  );
}

/** The Book / Get tickets control in its looks: teal fill for a live link, navy outline for the request rail. */
export function DetailsBookControl({ book, testId }: { book: DetailsBookAction; testId: string }) {
  const tall = "h-11 w-full md:h-9 md:w-auto";
  if (book.kind === "link") {
    const external = /^https?:\/\//i.test(book.href);
    return (
      <a
        href={book.href}
        data-testid={testId}
        className={`${DETAILS_BOOK_LIVE_CLASS} ${tall} justify-center`}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {book.label}
      </a>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      className={`${book.live ? DETAILS_BOOK_LIVE_CLASS : DETAILS_BOOK_CLASS} ${tall} justify-center disabled:cursor-not-allowed disabled:opacity-50`}
      onClick={book.onPress}
      disabled={book.disabled}
    >
      {book.label}
    </button>
  );
}

export type DetailsActionSet = {
  /** The row, in the canonical order (includes officialSite; DetailsView parks it under "More"). */
  actions: Partial<Record<DetailsActionKey, ReactNode>>;
  /** The two icon controls the 390 top bar draws. */
  icons: Partial<Record<"save" | "share", ReactNode>>;
};

/** The whole set: the row and the two icons. */
export function detailsActionSet(input: DetailsActionInput): DetailsActionSet {
  const prefix = input.testIdPrefix;
  const id = (key: DetailsActionKey, fallback: string): string => input.testIds?.[key] ?? fallback;

  const addNode = input.addNode
    ? input.addNode
    : input.add
      ? (
          <button
            type="button"
            data-testid={id("add", `${prefix}-add`)}
            className={`h-11 w-full whitespace-nowrap rounded-lg border px-4 text-[13px] font-semibold md:h-9 md:w-auto ${ADD_FILL}`}
            onClick={input.add.onClick}
          >
            {PLAN_ACTIONS_COPY.saveToPlan}
          </button>
        )
      : null;

  const actions: Partial<Record<DetailsActionKey, ReactNode>> = {
    ...(addNode ? { add: addNode } : {}),
    ...(input.ask
      ? {
          ask: (
            <AskExpertButton
              testId={id("ask", `${prefix}-ask`)}
              city={input.ask.city}
              subject={input.ask.subject}
              returnTo={input.ask.returnTo ?? null}
              className={`${DETAILS_BOOK_CLASS} h-11 w-full justify-center whitespace-nowrap md:h-9 md:w-auto`}
            />
          ),
        }
      : {}),
    ...(input.book
      ? { book: <DetailsBookControl book={input.book} testId={id("book", `${prefix}-book`)} /> }
      : {}),
    ...(input.save
      ? {
          save: (
            <SaveToggle
              item={input.save}
              showLabel
              testId={id("save", `${prefix}-save`)}
              className="h-11 w-full justify-center whitespace-nowrap rounded-lg px-4 text-[13px] md:h-9 md:w-auto"
            />
          ),
        }
      : {}),
    ...(input.share
      ? {
          share: (
            <DetailsShareButton
              title={input.share.title}
              url={input.share.url}
              testId={id("share", `${prefix}-share`)}
            />
          ),
        }
      : {}),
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

  const icons: DetailsActionSet["icons"] = {
    ...(input.save
      ? {
          save: (
            <SaveToggle
              item={input.save}
              showLabel={false}
              testId={id("save", `${prefix}-save`)}
              className="h-11 w-11 justify-center border-0 bg-transparent shadow-none hover:bg-transparent"
            />
          ),
        }
      : {}),
    ...(input.share
      ? {
          share: (
            <DetailsShareButton
              iconOnly
              title={input.share.title}
              url={input.share.url}
              testId={id("share", `${prefix}-share`)}
            />
          ),
        }
      : {}),
  };

  return { actions, icons };
}

/** The row alone, for a caller (or a test) that only needs the five actions. */
export function detailsActions(input: DetailsActionInput): Partial<Record<DetailsActionKey, ReactNode>> {
  return detailsActionSet(input).actions;
}

/** The "More" glyph a caller may need to draw beside the row (kept here so the icon has one home). */
export function DetailsMoreGlyph() {
  return <Ellipsis aria-hidden="true" />;
}
