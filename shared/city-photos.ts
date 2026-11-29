/**
 * Momentum rail photos — every city the home "Cities with momentum this month" rail can draw gets one Wikimedia
 * Commons file, with its author and licence (ledger `2026-11-29-momentum-commons`).
 *
 * RULING (Coding Bot, Nov 29 2026): the credit lives HERE, in a shared module keyed by city slug — no schema change.
 * The API attaches it per city, and the tile renders "Author / Wikimedia Commons, Licence" like the gem card.
 * Migration 448 writes the same URLs onto the existing `travel_pulse_cities` rows; it carries NO credit column,
 * because the credit is editorial data, not row data.
 *
 * THE RULE: a city photo is an allowed Commons original — `isAllowedOwnOrCommonsPhoto` accepts
 * `https://upload.wikimedia.org/` — landscape, a recognisable landmark or skyline, licence CC0 / public domain /
 * CC BY / CC BY-SA only. A city with no verified candidate is ABSENT here on purpose: `cityPhotoFor` returns null,
 * the API sends `imageUrl: null`, and the tile draws no photo — never an Unsplash one.
 *
 * Thumbnails are ~1200px served from `upload.wikimedia.org` (the API's `thumb.wikimedia.org` alias is rewritten and
 * its `utm_*` query stripped, because the gate matches the host exactly).
 */
export interface CityPhoto {
  /** `https://upload.wikimedia.org/…`, ~1200px wide. */
  url: string;
  /** The Commons file page — the credit links here. */
  sourcePage: string;
  author: string;
  license: string;
}

/** Keyed by the city slug the rail resolves from `city_name` (lowercase, spaces → hyphens). */
export const CITY_PHOTOS: Readonly<Record<string, CityPhoto>> = {
  bali: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg/1280px-Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg",
    author: "Davenbelle",
    license: "Public domain",
  },
  bangkok: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f6/Bangkok_skytrain_sunset.jpg/1280px-Bangkok_skytrain_sunset.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Bangkok_skytrain_sunset.jpg",
    author: "Diliff",
    license: "CC BY-SA 3.0",
  },
  barcelona: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/74/Sagrada_Familia_March_2015-10a.jpg/1280px-Sagrada_Familia_March_2015-10a.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Sagrada_Familia_March_2015-10a.jpg",
    author: "Alvesgaspar",
    license: "CC BY-SA 4.0",
  },
  cartagena: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/2/28/Cartagena_de_Indias.JPG/1280px-Cartagena_de_Indias.JPG",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Cartagena_de_Indias.JPG",
    author: "Jean-Philippe Boulet",
    license: "CC BY 3.0",
  },
  "cape-town": {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/cc/Table_Mountain%2C_Cape_Town_%28P1050222%29.jpg/1280px-Table_Mountain%2C_Cape_Town_%28P1050222%29.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Table_Mountain,_Cape_Town_(P1050222).jpg",
    author: "Matti Blume",
    license: "CC BY-SA 4.0",
  },
  dubai: {
    url: "https://upload.wikimedia.org/wikipedia/commons/9/9f/Dubai_Marina_Skyline_on_7_September_2007_Pict_1.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Dubai_Marina_Skyline_on_7_September_2007_Pict_1.jpg",
    author: "Imre Solt",
    license: "CC BY-SA 3.0",
  },
  edinburgh: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/ef/Edinburgh_Castle_Rock.jpg/1280px-Edinburgh_Castle_Rock.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_Rock.jpg",
    author: "Saffron Blaze",
    license: "CC BY-SA 3.0",
  },
  goa: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/ca/At_Palolem_Beach_-_panoramio.jpg/1280px-At_Palolem_Beach_-_panoramio.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:At_Palolem_Beach_-_panoramio.jpg",
    author: "Deepak Patil",
    license: "CC BY-SA 3.0",
  },
  jaipur: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg/1280px-20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg",
    author: "Jakub Hałun",
    license: "CC BY-SA 4.0",
  },
  lisbon: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/2/2e/TRANVIA_ALFAMA_%28Lisboa%29Alfama.jpg/1280px-TRANVIA_ALFAMA_%28Lisboa%29Alfama.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:TRANVIA_ALFAMA_(Lisboa)Alfama.jpg",
    author: "Celtacorto",
    license: "CC BY-SA 3.0",
  },
  london: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7a/Tower_Bridge_at_Night.JPG/1280px-Tower_Bridge_at_Night.JPG",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Tower_Bridge_at_Night.JPG",
    author: "Martin Falbisoner",
    license: "CC BY-SA 3.0",
  },
  marrakech: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/ec/Koutoubia_Mosque2%28js%29.jpg/1280px-Koutoubia_Mosque2%28js%29.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Koutoubia_Mosque2(js).jpg",
    author: "Jerzy Strzelecki",
    license: "CC BY 3.0",
  },
  mumbai: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b7/Gateway_Of_India.jpg/1280px-Gateway_Of_India.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Gateway_Of_India.jpg",
    author: "Joe Ravi",
    license: "CC BY-SA 3.0",
  },
  "new-york": {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3a/Lower_Manhattan_from_Jersey_City_July_2014_002.jpg/1280px-Lower_Manhattan_from_Jersey_City_July_2014_002.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Lower_Manhattan_from_Jersey_City_July_2014_002.jpg",
    author: "King of Hearts",
    license: "CC BY-SA 3.0",
  },
  kyoto: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/Kiyomizu-dera%2C_Kyoto%2C_November_2016_-01.jpg/1280px-Kiyomizu-dera%2C_Kyoto%2C_November_2016_-01.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Kiyomizu-dera,_Kyoto,_November_2016_-01.jpg",
    author: "Martin Falbisoner",
    license: "CC BY-SA 4.0",
  },
  porto: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/2/29/Historic_buildings_along_the_Douro_River%2C_Porto_%2826474227779%29.jpg/1280px-Historic_buildings_along_the_Douro_River%2C_Porto_%2826474227779%29.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Historic_buildings_along_the_Douro_River,_Porto_(26474227779).jpg",
    author: "Matt Kieffer",
    license: "CC BY-SA 2.0",
  },
  paris: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/bd/Sous_la_Tour_Eiffel_1.jpg/1280px-Sous_la_Tour_Eiffel_1.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Sous_la_Tour_Eiffel_1.jpg",
    author: "Jebulon",
    license: "CC0",
  },
  rome: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/5/53/Colosseum_in_Rome%2C_Italy_-_April_2007.jpg/1280px-Colosseum_in_Rome%2C_Italy_-_April_2007.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Colosseum_in_Rome,_Italy_-_April_2007.jpg",
    author: "Diliff",
    license: "CC BY-SA 2.5",
  },
  sydney: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Sydney_Opera_House_01.jpg/1280px-Sydney_Opera_House_01.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Sydney_Opera_House_01.jpg",
    author: "Bernard Gagnon",
    license: "CC BY-SA 3.0",
  },
  tokyo: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Skytree_Tower_%28219903671%29.jpeg/1280px-Skytree_Tower_%28219903671%29.jpeg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Skytree_Tower_(219903671).jpeg",
    author: "Andrew Currie",
    license: "CC BY-SA 3.0",
  },
  bogota: {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/0/04/Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg/1280px-Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg",
    sourcePage: "https://commons.wikimedia.org/wiki/File:Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg",
    author: "diego_cue",
    license: "CC BY-SA 3.0",
  },
};

export function citySlug(cityName: string): string {
  return cityName.trim().toLowerCase().replace(/\s+/g, "-");
}

/** The verified photo for a city, or null when it has none (the tile then draws no photo — never an Unsplash one). */
export function cityPhotoFor(cityName: string | null | undefined): CityPhoto | null {
  if (!cityName) return null;
  return CITY_PHOTOS[citySlug(cityName)] ?? null;
}

/** "Author / Wikimedia Commons, Licence" — the gem card's format. */
export function cityPhotoCredit(photo: CityPhoto): string {
  return `${photo.author} / Wikimedia Commons, ${photo.license}`;
}
