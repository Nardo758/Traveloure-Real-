/**
 * Per-area recruit covers (2026-12-05/06). A recruit ad uses only its own cover; it never borrows a
 * feed item's photo, so every place keeps its own image. Any area not in this map uses the plain navy
 * fallback until Leon supplies a cover.
 *
 * The exact cover URL, author/source, licence and verbatim credit line come from the brief. The
 * Unsplash download location on HIG-1 is stored only; no Unsplash API is called.
 */
export interface RecruitAnchorCover {
  slug: string;
  url: string;
  author: string;
  authorUrl: string;
  sourceUrl: string;
  licence: string;
  licenceUrl: string;
  /** The author text exactly as the credit line prints it (may be longer than `author`). */
  creditAuthor: string;
  creditPrefix: string;
  creditSeparator: string;
  /** The licence text printed in the line; null when the line names no separate licence. */
  creditLicence: string | null;
  creditSuffix: string;
  unsplashDownloadLocation?: string;
}

const WIKIMEDIA_SUFFIX = ", via Wikimedia Commons";

const COVERS: Readonly<Record<string, RecruitAnchorCover>> = {
  arashiyama: {
    slug: "arashiyama",
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6f/Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg/1920px-Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg",
    author: "Hyougushi",
    authorUrl: "https://www.flickr.com/photos/hyougushi/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg",
    licence: "CC BY-SA 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/2.0",
    creditAuthor: "Hyougushi from Arashiyama, Kyoto",
    creditPrefix: "Photo: ",
    creditSeparator: " / ",
    creditLicence: "CC BY-SA 2.0",
    creditSuffix: WIKIMEDIA_SUFFIX,
  },
  fushimi: {
    slug: "fushimi",
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/Kyoto_Fushimi_Horikawa01s4592.jpg/1920px-Kyoto_Fushimi_Horikawa01s4592.jpg",
    author: "663highland",
    authorUrl: "https://commons.wikimedia.org/wiki/User:663highland",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Kyoto_Fushimi_Horikawa01s4592.jpg",
    licence: "CC BY 2.5",
    licenceUrl: "https://creativecommons.org/licenses/by/2.5",
    creditAuthor: "663highland",
    creditPrefix: "Photo: ",
    creditSeparator: " / ",
    creditLicence: "CC BY 2.5",
    creditSuffix: WIKIMEDIA_SUFFIX,
  },
  "ginkaku-ji-philosophers-path": {
    slug: "ginkaku-ji-philosophers-path",
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9a/Path_of_Philosophy_%283613021118%29.jpg/1920px-Path_of_Philosophy_%283613021118%29.jpg",
    author: "KimonBerlin",
    authorUrl: "https://www.flickr.com/people/81943113@N00",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Path_of_Philosophy_(3613021118).jpg",
    licence: "CC BY-SA 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/2.0",
    creditAuthor: "KimonBerlin",
    creditPrefix: "Photo: ",
    creditSeparator: " / ",
    creditLicence: "CC BY-SA 2.0",
    creditSuffix: WIKIMEDIA_SUFFIX,
  },
  higashiyama: {
    slug: "higashiyama",
    url: "https://images.unsplash.com/photo-1780761424314-ba31d4cef72f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NTk5NjF8MHwxfHNlYXJjaHwzfHxLeW90byUyMEhpZ2FzaGl5YW1hJTIwc3RyZWV0JTIwcGVvcGxlJTIwa2ltb25vfGVufDF8MHx8fDE3OTYzODM5MDd8MA&ixlib=rb-4.1.0&q=80&w=1600",
    author: "EMANUELE Ricciardi",
    authorUrl: "https://unsplash.com/@manuricc2_kl?utm_source=traveloure&utm_medium=referral",
    sourceUrl: "https://unsplash.com/photos/people-walk-along-a-traditional-japanese-street-with-old-buildings-lVs5LCEDUZk?utm_source=traveloure&utm_medium=referral",
    licence: "Unsplash License",
    licenceUrl: "https://unsplash.com/license",
    creditAuthor: "EMANUELE Ricciardi",
    creditPrefix: "Photo by ",
    creditSeparator: " on ",
    creditLicence: "Unsplash",
    creditSuffix: "",
    unsplashDownloadLocation: "https://api.unsplash.com/photos/lVs5LCEDUZk/download?ixid=M3w4NTk5NjF8MHwxfHNlYXJjaHwzfHxLeW90byUyMEhpZ2FzaGl5YW1hJTIwc3RyZWV0JTIwcGVvcGxlJTIwa2ltb25vfGVufDF8MHx8fDE3OTYzODM5MDd8MA",
  },
  "kawaramachi-sanjo": {
    slug: "kawaramachi-sanjo",
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/8/85/%E4%B8%89%E6%9D%A1%E5%A4%A7%E6%A9%8B_Sanjo_Ohashi_%2822402221530%29.jpg/1920px-%E4%B8%89%E6%9D%A1%E5%A4%A7%E6%A9%8B_Sanjo_Ohashi_%2822402221530%29.jpg",
    author: "nobu3withfoxy",
    authorUrl: "https://www.flickr.com/people/62164829@N03",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:%E4%B8%89%E6%9D%A1%E5%A4%A7%E6%A9%8B_Sanjo_Ohashi_(22402221530).jpg",
    licence: "CC BY 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0",
    creditAuthor: "nobu3withfoxy from Iga, Mie, Japan",
    creditPrefix: "Photo: ",
    creditSeparator: " / ",
    creditLicence: "CC BY 2.0",
    creditSuffix: WIKIMEDIA_SUFFIX,
  },
  "kurama-kibune": {
    slug: "kurama-kibune",
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/%E9%9E%8D%E9%A6%AC%E5%AF%BA_Kurama_Temple_%2855081975762%29.jpg/1920px-%E9%9E%8D%E9%A6%AC%E5%AF%BA_Kurama_Temple_%2855081975762%29.jpg",
    author: "nagi usano",
    authorUrl: "https://www.flickr.com/people/cafetricot/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:%E9%9E%8D%E9%A6%AC%E5%AF%BA_Kurama_Temple_(55081975762).jpg",
    licence: "CC BY 4.0",
    licenceUrl: "https://creativecommons.org/licenses/by/4.0",
    creditAuthor: "nagi usano",
    creditPrefix: "Photo: ",
    creditSeparator: " / ",
    creditLicence: "CC BY 4.0",
    creditSuffix: WIKIMEDIA_SUFFIX,
  },
  pontocho: {
    slug: "pontocho",
    url: "https://images.unsplash.com/photo-1758781929323-7c1b1dd380cb?auto=format&fit=crop&w=1600&q=80",
    author: "Thien Nguyen",
    authorUrl: "https://unsplash.com/@th1ennguyen",
    sourceUrl: "https://unsplash.com/photos/4kXzahbiiJc",
    licence: "Unsplash License",
    licenceUrl: "https://unsplash.com/license",
    creditAuthor: "Thien Nguyen",
    creditPrefix: "",
    creditSeparator: " / Unsplash, ",
    creditLicence: "Unsplash License",
    creditSuffix: "",
  },
};

export const RECRUIT_ANCHOR_COVERS: Readonly<Record<string, RecruitAnchorCover>> = COVERS;

/** The explicit cover for a recruit anchor, or null when it uses the navy fallback. */
export function recruitAnchorCover(slug: string | null | undefined): RecruitAnchorCover | null {
  const key = (slug ?? "").trim().toLowerCase();
  return key ? COVERS[key] ?? null : null;
}
