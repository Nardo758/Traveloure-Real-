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

export function selectPhotos(candidates: readonly any[], slot: "tile" | "cover" | "wide"): any[] {
  const width = allowedThumbWidth(slot);
  return candidates
    .filter((p) => !photoProblem(p))
    .slice(0, 4)
    .map((p) => ({ ...p, thumbUrl: commonsThumb(p.url, width as 960 | 1920), downloadLocation: p.downloadLocation ?? null }));
}
