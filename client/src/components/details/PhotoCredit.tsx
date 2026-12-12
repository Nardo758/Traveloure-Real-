/**
 * P5-7a (2026-12-05). The Details credit line, linked like the tile/anchor credit: the author name opens the source
 * file/photo page, the licence name opens the licence page. No link is drawn when the row stores no URL.
 * `target="_blank" rel="noopener noreferrer"` on every link.
 *
 * The visible words are `photoCreditLine`'s, exactly (board 1's one format per source, restated Dec 10):
 *   Commons  "Photo: {author} / {licence}, via Wikimedia Commons"  — author and licence linked, the source plain
 *   Unsplash "Photo by {name} on Unsplash"                         — name and Unsplash linked
 *   partner  "Image: {partner}"                                    — the stored display line, shown as stored
 * A stored display line has its author and licence substrings linked in place, so the approved wording survives.
 */
import React, { type ReactNode } from "react";
import { photoCreditLine, type DetailsPhoto } from "@/lib/details";

function safeHref(url: string | null | undefined): string | null {
  const value = (url ?? "").trim();
  return /^https?:\/\//i.test(value) ? value : null;
}

function creditLink(href: string, text: string, key: string): ReactNode {
  return (
    <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="underline">
      {text}
    </a>
  );
}

/** Link the author and licence words inside an exact stored display line, leaving every other word alone. */
function linkedDisplay(
  display: string,
  author: string,
  licence: string,
  authorHref: string | null,
  licenceHref: string | null,
): ReactNode {
  const marks = [
    { index: display.indexOf(author), length: author.length, href: authorHref, key: "author" },
    { index: display.indexOf(licence), length: licence.length, href: licenceHref, key: "licence" },
  ]
    .filter((mark) => mark.index >= 0 && mark.length > 0 && mark.href)
    .sort((a, b) => a.index - b.index);
  if (marks.length === 0) return display;
  const out: ReactNode[] = [];
  let cursor = 0;
  for (const mark of marks) {
    if (mark.index < cursor) continue; // overlapping matches: the earlier one wins
    if (mark.index > cursor) out.push(display.slice(cursor, mark.index));
    out.push(creditLink(mark.href as string, display.slice(mark.index, mark.index + mark.length), mark.key));
    cursor = mark.index + mark.length;
  }
  if (cursor < display.length) out.push(display.slice(cursor));
  return out;
}

export function PhotoCreditLine({
  photo,
  className,
}: {
  photo: DetailsPhoto | null | undefined;
  className?: string;
}) {
  if (!photo) return null;
  const line = photoCreditLine(photo);
  if (!line) return null;
  const author = (photo.author ?? "").trim();
  const licence = (photo.licence ?? "").trim();
  const display = (photo.display ?? "").trim();
  const sourceUrl = safeHref(photo.sourceUrl);
  const licenceUrl = safeHref(photo.licenceUrl);
  const source = (photo.source ?? "").trim();
  const isCommons = /wikimedia|commons/i.test(source) || /wikimedia|commons/i.test(photo.sourceUrl ?? "");
  const isUnsplash = /unsplash/i.test(source) || /unsplash/i.test(photo.sourceUrl ?? "");

  let content: ReactNode;
  if (display) {
    content = linkedDisplay(display, author, licence, sourceUrl, licenceUrl);
  } else if (isCommons && author && licence) {
    // "Photo: {author} / {licence}, via Wikimedia Commons" — the author and the licence are the two links.
    content = [
      "Photo: ",
      sourceUrl ? creditLink(sourceUrl, author, "author") : author,
      " / ",
      licenceUrl ? creditLink(licenceUrl, licence, "licence") : licence,
      ", via Wikimedia Commons",
    ];
  } else if (isUnsplash && author) {
    // "Photo by {name} on Unsplash" — the name opens the photo page, Unsplash opens its licence.
    const unsplashHref = licenceUrl ?? sourceUrl;
    content = [
      "Photo by ",
      sourceUrl ? creditLink(sourceUrl, author, "author") : author,
      " on ",
      unsplashHref ? creditLink(unsplashHref, "Unsplash", "source") : "Unsplash",
    ];
  } else if (photo.checkedAt) {
    // The checked-date wording belongs to `photoCreditLine`; keep it plain rather than duplicate it.
    content = line;
  } else {
    // The same assembly `photoCreditLine` uses for its byline: present parts only, separators BETWEEN
    // them. Pushing the separator with the part left a leading one whenever the part before it was
    // absent, so a source-only photo read "Photo: / ours" instead of "Photo: ours". This branch exists
    // only to make those same parts clickable, so it must not word them differently.
    const byline: ReactNode[] = [];
    if (author) byline.push(sourceUrl ? creditLink(sourceUrl, author, "author") : author);
    if (source) byline.push(sourceUrl ? creditLink(sourceUrl, source, "source") : source);

    const pieces: ReactNode[] = ["Photo: "];
    byline.forEach((part, i) => {
      if (i > 0) pieces.push(" / ");
      pieces.push(part);
    });
    if (licence) {
      if (byline.length > 0) pieces.push(" \u00b7 ");
      pieces.push(licenceUrl ? creditLink(licenceUrl, licence, "licence") : licence);
    }
    content = pieces;
  }

  return (
    <p className={className} data-testid="details-photo-credit">
      {content}
    </p>
  );
}
