/**
 * Momentum rail photos â€” every city the home "Cities with momentum this month" rail can draw gets one
 * Unsplash photo under the Unsplash License (ledger `2026-11-30-momentum-unsplash`).
 *
 * The credit lives HERE, in a shared module keyed by city slug â€” no schema change. The API attaches it per
 * city, and the tile renders "Author / Unsplash". Migration 449 writes the same URLs onto the existing
 * `travel_pulse_cities` rows; it carries no credit column because the credit is editorial data.
 *
 * Every entry was chosen by eye: landscape, daylight or golden hour, a recognisable landmark/street/skyline,
 * no night, no people as the subject, no text/logos. A city with no verified candidate is ABSENT here; the
 * tile then draws no photo (#2135).
 */
export interface CityPhoto {
  /** `https://images.unsplash.com/â€¦`, ~1280px wide. */
  url: string;
  /** The smaller tile URL (~640px). */
  thumbnailUrl: string;
  /** The Unsplash photo page â€” the credit links here. */
  sourcePage: string;
  author: string;
  license: string;
}

/** Keyed by the city slug the rail resolves from `city_name` (lowercase, spaces â†’ hyphens). */
export const CITY_PHOTOS: Readonly<Record<string, CityPhoto>> = {
  "bali": {
    url: "https://images.unsplash.com/photo-1555400038-63f5ba517a47?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1555400038-63f5ba517a47?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/rice-terraces-in-tegelalang-bali--2WlTWZLnRc",
    author: "Niklas Weiss",
    license: "Unsplash License",
  },
  "bangkok": {
    url: "https://images.unsplash.com/photo-1613672803979-a6edfc5a179b?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1613672803979-a6edfc5a179b?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/wat-arun-temple-in-bangkok-0DKDTSFBXc8",
    author: "Anantachai Saothong",
    license: "Unsplash License",
  },
  "barcelona": {
    url: "https://images.unsplash.com/photo-1657705737451-85fd2bc9a90e?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1657705737451-85fd2bc9a90e?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/park-guell-with-a-tall-tower-2xomU4SF8Ck",
    author: "Yevgeniya Tyumina",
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
    url: "https://images.unsplash.com/photo-1626894169601-482d26b23f35?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1626894169601-482d26b23f35?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/white-and-brown-buildings-on-brown-mountain-near-body-of-water-during-daytime-F1po0flco3k",
    author: "Peter Burdon",
    license: "Unsplash License",
  },
  "edinburgh": {
    url: "https://images.unsplash.com/photo-1557096002-7f215e6b5dcf?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1557096002-7f215e6b5dcf?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/brown-concrete-castle-at-daytime-Y96OcAtUWw0",
    author: "Ben Guerin",
    license: "Unsplash License",
  },
  "goa": {
    url: "https://images.unsplash.com/photo-1713777072955-f9e9d0657df4?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1713777072955-f9e9d0657df4?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-view-of-the-ocean-from-a-hill-KBLmUT-2WJo",
    author: "Rohit Sardar",
    license: "Unsplash License",
  },
  "jaipur": {
    url: "https://images.unsplash.com/photo-1578999935853-4ec5fa6c1f60?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1578999935853-4ec5fa6c1f60?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/hawa-mahal-india-LgQoL6eOdHs",
    author: "Roberto Reposo",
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
    url: "https://images.unsplash.com/photo-1533929736458-ca588d08c8be?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1533929736458-ca588d08c8be?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/tower-bridge-and-london-skyscrapers-Q6UehpkBSnQ",
    author: "Charles Postiaux",
    license: "Unsplash License",
  },
  "marrakech": {
    url: "https://images.unsplash.com/photo-1597212618440-806262de4f6b?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1597212618440-806262de4f6b?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/koutoubia-mosque-minaret-in-marrakesh-CFKksjYRSQ8",
    author: "Paul Macallan",
    license: "Unsplash License",
  },
  "mumbai": {
    url: "https://images.unsplash.com/photo-1595658658481-d53d3f999875?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1595658658481-d53d3f999875?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/gateway-of-india-and-taj-mahal-MxabbMSLr_M",
    author: "Renzo D'souza",
    license: "Unsplash License",
  },
  "new-york": {
    url: "https://images.unsplash.com/photo-1448317846460-907988886b33?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1448317846460-907988886b33?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/empire-state-building-in-new-york-GMTx7uC6lNc",
    author: "Todd Quackenbush",
    license: "Unsplash License",
  },
  "kyoto": {
    url: "https://images.unsplash.com/photo-1729864881494-d96345092845?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1729864881494-d96345092845?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/a-tall-building-sitting-on-top-of-a-lush-green-hillside-sy48ommznWk",
    author: "Darren Budiman",
    license: "Unsplash License",
  },
  "porto": {
    url: "https://images.unsplash.com/photo-1593296402448-ecf0742379d7?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1593296402448-ecf0742379d7?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/aerial-view-of-city-buildings-during-daytime-iZvVvvltzXM",
    author: "Shaun Donnelly",
    license: "Unsplash License",
  },
  "paris": {
    url: "https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/eiffel-tower-paris-france-nnzkZNYWHaU",
    author: "Chris Karidis",
    license: "Unsplash License",
  },
  "rome": {
    url: "https://images.unsplash.com/photo-1663143050642-69240b347b2b?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1663143050642-69240b347b2b?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/colosseum-in-rome-at-golden-hour-7Y015gklIDg",
    author: "Matteo del Piano",
    license: "Unsplash License",
  },
  "sydney": {
    url: "https://images.unsplash.com/photo-1624138784614-87fd1b6528f8?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1624138784614-87fd1b6528f8?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/sydney-opera-house-near-body-of-water-during-daytime-JmuyB_LibRo",
    author: "Caleb",
    license: "Unsplash License",
  },
  "bogota": {
    url: "https://images.unsplash.com/photo-1759375352933-c96abe2e4be7?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1759375352933-c96abe2e4be7?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/cityscape-with-dramatic-clouds-and-sunbeams-BIaxvcmyUK4",
    author: "Reza Madani",
    license: "Unsplash License",
  },
  "tokyo": {
    url: "https://images.unsplash.com/photo-1614932750312-440cdfc45fea?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1614932750312-440cdfc45fea?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/white-and-gray-concrete-tower-under-blue-sky-during-daytime-ztHc0NRbf9c",
    author: "Ryoji Iwata",
    license: "Unsplash License",
  },
  "dubai": {
    url: "https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=1280&q=80",
    thumbnailUrl: "https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=640&q=80",
    sourcePage: "https://unsplash.com/photos/burj-khalifa-and-highway-in-dubai-Fr6zexbmjmc",
    author: "David Rodrigo",
    license: "Unsplash License",
  },
};

export function citySlug(cityName: string): string {
  // Diacritics are stripped so "BogotÃ¡" resolves to the `bogota` key.
  return cityName.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-");
}

/** The verified photo for a city, or null when it has none (the tile then draws no photo). */
export function cityPhotoFor(cityName: string | null | undefined): CityPhoto | null {
  if (!cityName) return null;
  return CITY_PHOTOS[citySlug(cityName)] ?? null;
}

/** "Author / Unsplash" â€” the rail tile's credit line. */
export function cityPhotoCredit(photo: CityPhoto): string {
  return `${photo.author} / Unsplash`;
}

