/**
 * P5-6a (2026-12-05). A section's recruit anchor ("Become {area}'s lead expert") normally borrows
 * the section's first gem photo. Pontocho's gem photo is a recognizable couple, which must not be
 * reused as the recruitment cover.
 *
 * Leon's replacement is Unsplash photo id `4kXzahbiiJc` ("traditional wooden buildings line a river
 * with people relaxing"), credit "Photo by Thien Nguyen on Unsplash". Resolving its image URL needs
 * the Unsplash API key, which is not present locally, so this pass SKIPS the cover and the Pontocho
 * recruit anchor renders the gradient — never the gem photo. Once a key is available, add the
 * resolved URL + credit here and pass it to the anchor instead; do not invent either.
 *
 * Every other area keeps its existing borrowed cover.
 */
const RECRUIT_ANCHOR_NO_GEM_PHOTO: ReadonlySet<string> = new Set(["pontocho"]);

/** True when the recruit anchor may borrow the section's gem photo; false makes it use the gradient. */
export function recruitAnchorBorrowsGemPhoto(slug: string | null | undefined): boolean {
  const key = (slug ?? "").trim().toLowerCase();
  if (!key) return true;
  return !RECRUIT_ANCHOR_NO_GEM_PHOTO.has(key);
}
