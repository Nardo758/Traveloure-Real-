/**
 * The bento tile's stored photo credit, drawn on the photo itself.
 *
 * `compactCredit` is the SAME parser the old city-feed cards use, so the words and links carry
 * over unchanged: "Author / Site, Licence", the attribution linked to the source page and the
 * licence linked to its own page. No new wording and no raw URL on the tile.
 */
import { compactCredit } from "@/lib/gem-photo-credit";

export function BentoPhotoCredit({ raw, id }: { raw: string | null | undefined; id?: string | null }) {
  const credit = compactCredit(raw);
  if (!credit) return null;
  const link = (href: string | null, text: string) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
        {text}
      </a>
    ) : (
      text
    );
  return (
    <span data-testid={id ? `bento-photo-credit-${id}` : "bento-photo-credit"}>
      {link(credit.sourceUrl, credit.who)}
      {credit.licence ? (
        <>
          {", "}
          {link(credit.licenceUrl, credit.licence)}
        </>
      ) : null}
    </span>
  );
}
