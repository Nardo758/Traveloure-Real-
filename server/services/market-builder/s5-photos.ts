/** P5 S5 pure photo selection. No network. */
export const ALLOWED_COMMONS_STEPS = [960, 1920] as const;

export function allowedThumbWidth(slot: "tile" | "cover" | "wide"): number {
  return slot === "tile" ? 960 : 1920;
}

export function commonsThumb(url: string, width: 960 | 1920 = 1920): string {
  if (!/upload\.wikimedia\.org/.test(url)) return url;
  return url.replace(/\/(\d+)px-/, `/${width}px-`);
}

export function photoProblem(photo: any): string | null {
  if (!photo) return "missing photo";
  if (photo.banned) return "banned photo";
  if (!photo.author) return "missing author";
  if (!photo.licence) return "missing licence";
  if (/\/original\//.test(photo.url ?? "")) return "original file not allowed";
  return null;
}

export function heuristicRank(candidates: readonly any[], subjectWords: readonly string[] = []): any[] {
  const score = (p: any) => {
    const text = `${p.title ?? ""} ${p.description ?? ""} ${p.category ?? ""}`.toLowerCase();
    let s = Math.min(Number(p.width ?? 0) / 1000, 10);
    if (/\b(day|daylight|sunny|sunlit|morning|afternoon)\b/.test(text)) s += 5;
    if (/\b(night|dark|gloomy|empty|rain)\b/.test(text)) s -= 5;
    for (const word of subjectWords) if (word && text.includes(word.toLowerCase())) s += 3;
    if (/\b(people|person|crowd|visitor)\b/.test(text)) s += 2;
    return s;
  };
  return candidates.slice().sort((a, b) => score(b) - score(a));
}

export function selectPhotos(candidates: readonly any[], slot: "tile" | "cover" | "wide"): any[] {
  const width = allowedThumbWidth(slot);
  return candidates
    .filter((p) => !photoProblem(p))
    .slice(0, 4)
    .map((p) => ({ ...p, thumbUrl: commonsThumb(p.url, width as 960 | 1920), downloadLocation: p.downloadLocation ?? null }));
}
