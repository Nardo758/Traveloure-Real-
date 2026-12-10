import * as React from "react";

/**
 * EventPhotoCredit — the one credit line under an event photo (EVENTS-ROW-1, Dec 8 2026).
 * Unsplash gets the named photographer plus the site link; any other source gets the old cards'
 * "Photo: {author} / {licence}, via {source}" line. Never renders a bare source name and never
 * renders without a full credit.
 */
export function EventPhotoCredit({
  author,
  authorUrl,
  licence,
  source,
}: {
  author?: string | null;
  authorUrl?: string | null;
  licence?: string | null;
  source?: string | null;
}) {
  const name = (author ?? "").trim();
  const sourceText = (source ?? "").trim();
  if (!name) return null;
  const isUnsplash = /unsplash/i.test(sourceText);
  if (isUnsplash) {
    return (
      <span>
        Photo by{" "}
        {authorUrl ? (
          <a href={authorUrl} target="_blank" rel="noopener noreferrer" className="underline">
            {name}
          </a>
        ) : (
          name
        )}{" "}
        on{" "}
        <a href="https://unsplash.com" target="_blank" rel="noopener noreferrer" className="underline">
          Unsplash
        </a>
      </span>
    );
  }
  const licenceText = (licence ?? "").trim();
  if (!licenceText) return null;
  return (
    <span>
      {"Photo: "}
      {authorUrl ? (
        <a href={authorUrl} target="_blank" rel="noopener noreferrer" className="underline">
          {name}
        </a>
      ) : (
        name
      )}
      {" / "}
      {licenceText}
      {sourceText ? <>{", via "}{sourceText}</> : null}
    </span>
  );
}
