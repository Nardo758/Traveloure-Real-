/** P5 S2: source suggestions and the hard LOOKUP refusal list. No network. */
export const LOOKUP_URL_PATTERN = /(^|\.)(google\.[a-z.]+|maps\.google\.[a-z.]+|eventbrite\.[a-z.]+|tripadvisor\.[a-z.]+|yelp\.[a-z.]+)$/i;

export interface SourceSuggestion { url: string; sourceType: "traveloure" | "official" | "open_data" | "partner" | "lookup"; title?: string }
export interface AdmittedSuggestion { url: string; sourceType: "traveloure" | "official" | "open_data" | "partner" }

export function hostOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

export function isLookupUrl(url: string): boolean {
  return LOOKUP_URL_PATTERN.test(hostOf(url));
}

export function admitSuggestions(suggestions: readonly SourceSuggestion[]): { admitted: AdmittedSuggestion[]; refused: SourceSuggestion[] } {
  const admitted: AdmittedSuggestion[] = [];
  const refused: SourceSuggestion[] = [];
  for (const suggestion of suggestions) {
    if (suggestion.sourceType === "lookup" || isLookupUrl(suggestion.url)) { refused.push(suggestion); continue; }
    admitted.push({ url: suggestion.url, sourceType: suggestion.sourceType });
  }
  return { admitted, refused };
}
