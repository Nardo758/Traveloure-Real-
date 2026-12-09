/** Wikimedia Commons photo search. Pure parser + a rate-limited fetch wrapper. */
const UA = "TraveloureMarketBuilder/1.0 (content research; contact ops@traveloure.com)";

export interface CommonsPhoto { url: string; originalUrl: string; author: string | null; licence: string | null; licenceUrl: string | null; title: string; width: number; downloadLocation: null }

export function parseCommonsResponse(payload: any, width: 960 | 1920): CommonsPhoto[] {
  const pages = payload?.query?.pages ?? {};
  return Object.values<any>(pages).map((page) => {
    const info = page?.imageinfo?.[0];
    if (!info) return null;
    const meta = info.extmetadata ?? {};
    const text = (v: any) => String(v?.value ?? "").replace(/<[^>]*>/g, "").trim() || null;
    return {
      url: info.thumburl ?? info.url,
      originalUrl: info.url,
      author: text(meta.Artist),
      licence: text(meta.LicenseShortName),
      licenceUrl: text(meta.LicenseUrl),
      title: String(page.title ?? ""),
      width,
      downloadLocation: null,
    };
  }).filter(Boolean) as CommonsPhoto[];
}

export async function searchCommons(query: string, width: 960 | 1920, fetchImpl: typeof fetch = fetch): Promise<CommonsPhoto[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=${width}&format=json&origin=*`;
  const response = await fetchImpl(url, { headers: { "user-agent": UA } });
  if (!response.ok) throw new Error(`commons_${response.status}`);
  await new Promise((r) => setTimeout(r, 250));
  return parseCommonsResponse(await response.json(), width);
}
