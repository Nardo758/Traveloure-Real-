/**
 * THE ONE CLIENT CALLER OF THE COVER-PHOTO RAIL (P0-16).
 *
 * `POST /api/provider/services/:id/cover-photo` is the owner-gated, magic-byte-gated upload that
 * stores a managed cover (`covers:<key>`) and answers with the proxy path. It takes a RAW body, not
 * multipart, so it cannot be driven through `apiRequest`'s JSON shape - which is why the fetch was
 * written out by hand in the photos drawer, and why a second surface that needed it would otherwise
 * write it out again. One implementation, several callers (CLAUDE.md 18 rule 1).
 *
 * It RETURNS the outcome and never throws or toasts: the property builder uploads after a creation
 * that has already succeeded, where a failed photo must report itself without undoing anything
 * (CLAUDE.md 15b), and the drawer wants the server's own sentence in its own toast.
 */

/** What the rail actually accepts. Checked by magic bytes server-side; this is the honest filter. */
export const COVER_UPLOAD_TYPES = ["image/jpeg", "image/png"] as const;

export function coverFileAccepted(file: { type?: string } | null | undefined): boolean {
  return !!file?.type && (COVER_UPLOAD_TYPES as readonly string[]).includes(file.type);
}

export type CoverUploadResult =
  | { ok: true; imageUrl: string | null }
  | { ok: false; message: string };

export const COVER_UPLOAD_COPY = {
  wrongType: "JPEG or PNG images only.",
} as const;

export async function uploadListingCover(serviceId: string, file: File): Promise<CoverUploadResult> {
  if (!coverFileAccepted(file)) return { ok: false, message: COVER_UPLOAD_COPY.wrongType };
  try {
    const res = await fetch(`/api/provider/services/${serviceId}/cover-photo`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": file.type },
      body: file,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      // The server's own sentence (not an image, too large, storage unavailable, a photo block),
      // never a generic failure and never a fake success.
      return { ok: false, message: (body as { message?: string } | null)?.message ?? `Upload failed (${res.status})` };
    }
    const imageUrl = typeof (body as { imageUrl?: unknown } | null)?.imageUrl === "string"
      ? (body as { imageUrl: string }).imageUrl
      : null;
    return { ok: true, imageUrl };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Upload failed." };
  }
}
