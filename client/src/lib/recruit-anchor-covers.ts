/**
 * P5-6a/P5-6c (2026-12-05). A section's recruit anchor ("Become {area}'s lead expert")
 * normally borrows the section's first gem photo. Pontocho's gem photo is a recognizable
 * couple, which must not be reused as the recruitment cover.
 *
 * Pontocho's cover is Unsplash photo id 4kXzahbiiJc. The image URL and credit are read from
 * the public photo page, so no Unsplash API key is needed. Every other area keeps its
 * existing borrowed cover.
 */
export interface RecruitAnchorCover {
  slug: string;
  url: string;
  author: string;
  authorUrl: string;
  sourceUrl: string;
  licence: string;
  licenceUrl: string;
}

const COVERS: Readonly<Record<string, RecruitAnchorCover>> = {
  pontocho: {
    slug: "pontocho",
    url: "https://images.unsplash.com/photo-1758781929323-7c1b1dd380cb?auto=format&fit=crop&w=1600&q=80",
    author: "Thien Nguyen",
    authorUrl: "https://unsplash.com/@th1ennguyen",
    sourceUrl: "https://unsplash.com/photos/4kXzahbiiJc",
    licence: "Unsplash License",
    licenceUrl: "https://unsplash.com/license",
  },
};

const RECRUIT_ANCHOR_NO_GEM_PHOTO: ReadonlySet<string> = new Set(["pontocho"]);

/** The explicit cover for a recruit anchor, or null when it uses the normal photo rule. */
export function recruitAnchorCover(slug: string | null | undefined): RecruitAnchorCover | null {
  const key = (slug ?? "").trim().toLowerCase();
  return key ? COVERS[key] ?? null : null;
}

/** True when the recruit anchor may borrow the section's gem photo; false makes it use the cover or gradient. */
export function recruitAnchorBorrowsGemPhoto(slug: string | null | undefined): boolean {
  const key = (slug ?? "").trim().toLowerCase();
  if (!key) return true;
  return !RECRUIT_ANCHOR_NO_GEM_PHOTO.has(key);
}
