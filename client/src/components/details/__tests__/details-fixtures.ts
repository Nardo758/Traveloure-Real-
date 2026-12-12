/**
 * Board 5 fixtures (2026-12-09), shared by the Details tests.
 *
 * These are the board's own Kyoto examples as RECORDS — the shape a surface would pass once the missing fields exist
 * (a three-state transport, a nearest station with walk minutes, a previous stop). They are fixtures, not data: nothing
 * here is written to a database and nothing is fetched.
 */
export const FIXTURE_PHOTO = {
  url: "https://upload.wikimedia.example/chionin.jpg",
  author: "Marco Almbauer",
  source: "Wikimedia Commons",
  licence: "CC BY-SA 4.0",
  sourceUrl: "https://commons.wikimedia.example/wiki/File:Chionin.jpg",
  licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
};

export const FIXTURE_PARTNER_PHOTO = {
  url: "https://images.example.test/ryokan.jpg",
  display: "Image: Stay Partners",
  creditRequired: false,
};

export const EVENT_RECORD = {
  when: "Thu, Dec 31 · from 10:40 pm",
  venue: "Chion-in",
  area: "Higashiyama",
  priceNote: "Free to watch",
  overview:
    "Seventeen monks strike the great bell 108 times to see out the year. You watch; you don't ring it.",
  transport: { state: "not_included" as const, where: "venue" as const },
  bullets: ["The grounds fill early. Arrive well before the first strike.", "Entry closes once the viewing area is full."],
  station: { station: "Higashiyama Station", walkMinutes: 10 },
  lastStop: { minutes: 14, stop: "Kodai-ji" },
  organizerName: "Chion-in",
  officialUrl: "https://chion-in.example/new-year",
  ticketUrl: null,
};

export const GEM_RECORD = {
  area: "Kurama and Kibune",
  goodFor: "A quiet morning, photos of the lantern steps",
  overview: "A mountain shrine reached by a flight of stone steps lined with red lanterns.",
  source: { name: "Kibune Shrine official site", checkedAt: new Date("2026-12-01T00:00:00Z") },
  hours: "6 am to 8 pm, shorter in winter",
  admission: "Free",
  station: { station: "Kibuneguchi Station", walkMinutes: 30 },
  lastStop: { minutes: 55, stop: "Kurama-dera" },
  bookable: false,
};

export const SERVICE_RECORD = {
  duration: "1h 30m",
  area: "Gion",
  priceNote: "By quote",
  overview: "A host walks you through a full tea ceremony in a restored townhouse, then you whisk a bowl yourself.",
  transport: { state: "not_included" as const, where: "meeting_point" as const },
  included: ["A bowl of matcha and a seasonal sweet", "A guided walk through each step", "Time for photos at the end"],
  meetingPoint: "Gion",
  station: { station: "Gion-Shijo Station", walkMinutes: 6 },
  addressAfterBooking: true,
  providerName: "Hana Tea Room",
  price: "By quote",
  priceConfirmedBeforePay: true,
};

export const SUPPLY_RECORD = {
  isHotel: true,
  area: "Arashiyama",
  pricePartner: "Stay Partners",
  overview: "A small inn on the Katsura River, a short walk from Togetsukyo Bridge.",
  transport: { state: "not_stated" as const },
  checkIn: "15:00",
  checkOut: "11:00",
  station: { station: "Arashiyama Station (Hankyu)", walkMinutes: 8 },
  partnerName: "Stay Partners",
};

export const RECOMMENDATION_RECORD = {
  area: "Kawaramachi / Sanjo",
  goodFor: "Good for tea lovers",
  reasons: ["It is a short walk from your Day 2 stops.", "It fits the tea theme of your plan."],
  station: { station: "Kyoto Shiyakusho-mae Station", walkMinutes: 5 },
  lastStop: { minutes: 9, stop: "Nishiki Market" },
};

export const READY_MADE_RECORD = {
  duration: "3 days",
  city: "Kyoto",
  priceNote: "$900",
  overview: "A plan package built by a local expert: three paced days with the walking already worked out.",
  days: [
    { label: "Day 1", value: "Higashiyama: Sannenzaka and Ninenzaka, Yasaka Pagoda southern lane, Kodai-ji at dusk" },
    { label: "Day 2", value: "Arashiyama: Tenryu-ji, the bamboo grove, lunch by the river" },
    { label: "Day 3", value: "Kurama and Kibune: Kurama-dera, the walk over the hill, Kibune Shrine" },
  ],
  transport: { state: "included" as const, where: "between_stops" as const },
  dayOneStarts: { station: "Kiyomizu-Gojo Station", walkMinutes: 12 },
  bullets: ["Best from April to November.", "Day 3 includes a hill walk of about an hour."],
  authorName: "Aiko Tanaka",
  price: "$900",
};

export const EXPERT_RECORD = {
  city: "Kyoto",
  languages: ["English", "Japanese"],
  about:
    "I grew up in Kyoto and have guided here for twelve years. I plan slow days: fewer stops, better timing, and somewhere good to sit down.",
  offerings: [
    { name: "Plan check", price: "By quote" },
    { name: "Full trip plan", price: "By quote" },
  ],
};
