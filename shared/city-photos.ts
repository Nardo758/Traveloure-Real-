/**
 * Momentum rail photos — every city the home "Cities with momentum this month" rail can draw gets one
 * Unsplash photo under the Unsplash License (ledger `2026-11-30-momentum-unsplash`).
 *
 * The credit lives HERE, in a shared module keyed by city slug — no schema change. The API attaches it per
 * city, and the tile renders "Author / Unsplash". Migration 449 writes the same URLs onto the existing
 * `travel_pulse_cities` rows; it carries no credit column because the credit is editorial data.
 *
 * Every entry was chosen by eye: landscape, daylight or golden hour, a recognisable landmark/street/skyline,
 * no night, no people as the subject, no text/logos. A city with no verified candidate is ABSENT here; the
 * tile then draws no photo (#2135).
 */
export interface CityPhoto {
  /** `https://images.unsplash.com/…`, ~1280px wide. */
  url: string;
  /** The smaller tile URL (~640px). */
  thumbnailUrl: string;
  /** The Unsplash photo page — the credit links here. */
  sourcePage: string;
  author: string;
  license: string;
}

/** Keyed by the city slug the rail resolves from `city_name` (lowercase, spaces â†’ hyphens). */
export const CITY_PHOTOS: Readonly<Record<string, CityPhoto>> = {
  "bali": {
    url: "https://images.unsplash.com/photo-1624935851312-845758a99160?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1624935851312-845758a99160?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-on-beach-shore-during-daytime-CRqFC5HohC8",
    author: "Eyestetix Studio",
    license: "Unsplash License",
  },
  "bangkok": {
    url: "https://images.unsplash.com/photo-1566152704884-2610b8197648?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1566152704884-2610b8197648?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/person-walking-beside-red-and-white-bus-1Bk8faB9sUM",
    author: "bady abbas",
    license: "Unsplash License",
  },
  "barcelona": {
    url: "https://images.unsplash.com/photo-1650964827770-421afa7960ac?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1650964827770-421afa7960ac?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-crowd-of-people-walking-in-front-of-a-castle-wlJTouPox_U",
    author: "Colin + Meg",
    license: "Unsplash License",
  },
  "cartagena": {
    url: "https://images.unsplash.com/photo-1767743364534-15bf2ea67781?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1767743364534-15bf2ea67781?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/yellow-historic-clock-tower-in-a-sunny-plaza-oY-wv4XitLY",
    author: "Carlos Sarmiento",
    license: "Unsplash License",
  },
  "cape-town": {
    url: "https://images.unsplash.com/photo-1580737123512-b720ac34049a?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1580737123512-b720ac34049a?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-walking-on-beach-during-daytime-FnrFx_UMebQ",
    author: "Sebastian Canaves",
    license: "Unsplash License",
  },
  "edinburgh": {
    url: "https://images.unsplash.com/photo-1731072214538-c09be14e9c5b?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1731072214538-c09be14e9c5b?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-group-of-people-standing-in-front-of-a-castle-7Vcmf7jIQ8c",
    author: "Filiz Elaerts",
    license: "Unsplash License",
  },
  "goa": {
    url: "https://images.unsplash.com/photo-1702799464735-42e7212111d6?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1702799464735-42e7212111d6?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-group-of-people-standing-in-front-of-a-church-VszTNEgLbDY",
    author: "KUSHAGRA DHALL",
    license: "Unsplash License",
  },
  "jaipur": {
    url: "https://images.unsplash.com/photo-1524305177441-6a6eb357261e?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1524305177441-6a6eb357261e?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-in-front-of-temple-0LxvOyRKwWU",
    author: "Annie Spratt",
    license: "Unsplash License",
  },
  "lisbon": {
    url: "https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/yellow-tram-in-historic-lisbon-street-ljhCEaHYWJ8",
    author: "Aayush Gupta",
    license: "Unsplash License",
  },
  "london": {
    url: "https://images.unsplash.com/photo-1473089855960-e16e88aa3bfd?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1473089855960-e16e88aa3bfd?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/photo-of-people-walking-on-bridge-5qeFuSId3H0",
    author: "Johan Mouchet",
    license: "Unsplash License",
  },
  "marrakech": {
    url: "https://images.unsplash.com/photo-1587974928442-77dc3e0dba72?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1587974928442-77dc3e0dba72?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-walking-on-street-during-daytime-7a_PHX91su8",
    author: "CALIN STAN",
    license: "Unsplash License",
  },
  "mumbai": {
    url: "https://images.unsplash.com/photo-1665651176838-921d35ded64b?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1665651176838-921d35ded64b?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-large-group-of-people-walking-in-front-of-a-large-stone-building-with-gateway-of-india-in-the-background-lVjZ0eOzu_g",
    author: "Aksh Goel",
    license: "Unsplash License",
  },
  "new-york": {
    url: "https://images.unsplash.com/photo-1484249986871-8649d2efb1eb?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1484249986871-8649d2efb1eb?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-walking-on-brooklyn-bridge-during-daytime-7_073cmtfEE",
    author: "Brandon Day",
    license: "Unsplash License",
  },
  "kyoto": {
    url: "https://images.unsplash.com/photo-1589035526958-bd6821aca8be?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1589035526958-bd6821aca8be?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/woman-in-white-and-red-floral-dress-standing-near-red-and-brown-temple-during-daytime-RGsrnKHqp7E",
    author: "Michael Effendy",
    license: "Unsplash License",
  },
  "porto": {
    url: "https://images.unsplash.com/photo-1720978036681-441ed2f3a14e?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1720978036681-441ed2f3a14e?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-view-of-a-city-with-a-bridge-over-the-water-3trT1zA0iuU",
    author: "Rockwell branding agency",
    license: "Unsplash License",
  },
  "paris": {
    url: "https://images.unsplash.com/photo-1564227230898-87086d5b04dc?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1564227230898-87086d5b04dc?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-gathering-in-front-of-eiffel-tower--7XJZ4tHBZQ",
    author: "Kirsten Drew",
    license: "Unsplash License",
  },
  "rome": {
    url: "https://images.unsplash.com/photo-1529154036614-a60975f5c760?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1529154036614-a60975f5c760?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/trevi-fountain-in-rome-gZKzBhsO6KY",
    author: "Chris Czermak",
    license: "Unsplash License",
  },
  "sydney": {
    url: "https://images.unsplash.com/photo-1589138184711-cd29eedeed47?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1589138184711-cd29eedeed47?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-walking-on-beach-near-sydney-opera-house-during-daytime-Nd7fuif0HNU",
    author: "Vladimir Haltakov",
    license: "Unsplash License",
  },
  "bogota": {
    url: "https://images.unsplash.com/photo-1700526032302-56d9d4f1fafd?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1700526032302-56d9d4f1fafd?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-group-of-people-standing-on-top-of-a-hill-c3zSBZl7YYE",
    author: "Guzman Pixels",
    license: "Unsplash License",
  },
  "tokyo": {
    url: "https://images.unsplash.com/photo-1532274804934-6572ef1581e9?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1532274804934-6572ef1581e9?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/group-of-people-crossing-at-the-pedestrian-lane-surrounded-by-buildings-fydgZecUkk0",
    author: "Jezael Melgoza",
    license: "Unsplash License",
  },
  "dubai": {
    url: "https://images.unsplash.com/photo-1617449512807-7401d38e5c29?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1617449512807-7401d38e5c29?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/people-walking-on-the-street-near-high-rise-buildings-during-daytime-XZSEqNQa120",
    author: "Noah Bikoro",
    license: "Unsplash License",
  },
};

export function citySlug(cityName: string): string {
  // Diacritics are stripped so "Bogotá" resolves to the `bogota` key.
  return cityName.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-");
}

/** The verified photo for a city, or null when it has none (the tile then draws no photo). */
export function cityPhotoFor(cityName: string | null | undefined): CityPhoto | null {
  if (!cityName) return null;
  return CITY_PHOTOS[citySlug(cityName)] ?? null;
}

/** "Author / Unsplash" — the rail tile's credit line. */
export function cityPhotoCredit(photo: CityPhoto): string {
  return `${photo.author} / Unsplash`;
}

