/**
 * The ready-made listing panel's three author inputs (Leon, Dec 11 2026): transport between stops, Good to know and
 * the cover photo's credit. Pure. The author's panel and the listing PATCH read these rules and restate none.
 * A value over a limit is refused with the limit named, never trimmed to fit.
 */
import { z } from "zod";
import { transportPickupTypeEnum, transportStateEnum } from "./schema";

export const READY_MADE_TIP_MAX_COUNT = 6;
export const READY_MADE_TIP_MAX_CHARS = 140;
export const READY_MADE_TRANSPORT_NOTE_MAX_CHARS = 280;
export const READY_MADE_PICKUP_PLACE_MAX_CHARS = 200;
export const READY_MADE_COVER_CREDIT_MAX_CHARS = 200;

/** R55 (UNAPPROVED). */
export const READY_MADE_TIPS_LIMIT_LINE = `One line each, up to ${READY_MADE_TIP_MAX_COUNT}, ${READY_MADE_TIP_MAX_CHARS} characters each.`;
/** R24 (UNAPPROVED). */
export const READY_MADE_COVER_CREDIT_REFUSAL = "A cover needs a photographer, a license and a source.";

/** The fields the listing PATCH admits for these inputs. Shape only; the cross-field rules are below. */
export const readyMadeListingInputFields = {
  transportState: z.enum(transportStateEnum).nullable(),
  transportPickupType: z.enum(transportPickupTypeEnum).nullable(),
  transportNote: z.string().trim().max(READY_MADE_TRANSPORT_NOTE_MAX_CHARS).nullable(),
  transportPickupPlace: z.string().trim().max(READY_MADE_PICKUP_PLACE_MAX_CHARS).nullable(),
  goodToKnow: z.array(z.string()).nullable(),
  // Pets welcome (migration 483): yes, no, or null for not stated. A boolean only; there is no pets note.
  petsWelcome: z.boolean().nullable(),
  heroImageAuthor: z.string().trim().max(READY_MADE_COVER_CREDIT_MAX_CHARS).nullable(),
  heroImageLicence: z.string().trim().max(READY_MADE_COVER_CREDIT_MAX_CHARS).nullable(),
  heroImageSource: z.string().trim().max(READY_MADE_COVER_CREDIT_MAX_CHARS).nullable(),
};

const blank = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};

export type ReadyMadeTransportInput = {
  transportState?: string | null;
  transportPickupType?: string | null;
  transportNote?: string | null;
  transportPickupPlace?: string | null;
};

/**
 * The transport columns to store. The pickup type, the pickup place and the note belong to "Included" only: under any
 * other answer they are cleared, so a stale pickup never sits behind "Not included". Keys the caller did not send are
 * taken from what is stored, so a save of one field is judged against the whole answer.
 */
export function normalizeReadyMadeTransport(
  patch: ReadyMadeTransportInput,
  stored: ReadyMadeTransportInput,
): Required<ReadyMadeTransportInput> | null {
  const sent = ["transportState", "transportPickupType", "transportNote", "transportPickupPlace"].some((k) => (patch as any)[k] !== undefined);
  if (!sent) return null;
  const pick = (k: keyof ReadyMadeTransportInput) => blank(patch[k] !== undefined ? patch[k] : stored[k]);
  const state = pick("transportState");
  if (state !== "included") {
    return { transportState: state, transportPickupType: null, transportNote: null, transportPickupPlace: null };
  }
  return {
    transportState: state,
    transportPickupType: pick("transportPickupType"),
    transportNote: pick("transportNote"),
    transportPickupPlace: pick("transportPickupPlace"),
  };
}

export type TipsResult = { ok: true; tips: string[] | null } | { ok: false; message: string };

/** The Good to know list to store: trimmed, empty lines dropped, in the author's order. An empty list stores as none. */
export function admitReadyMadeTips(input: readonly unknown[] | null): TipsResult {
  if (input === null) return { ok: true, tips: null };
  const tips = input.map((t) => (typeof t === "string" ? t.trim() : "")).filter((t) => t !== "");
  if (tips.length > READY_MADE_TIP_MAX_COUNT) {
    return { ok: false, message: `Good to know takes up to ${READY_MADE_TIP_MAX_COUNT} tips. You have ${tips.length}.` };
  }
  const long = tips.findIndex((t) => t.length > READY_MADE_TIP_MAX_CHARS);
  if (long >= 0) {
    return { ok: false, message: `Tip ${long + 1} is ${tips[long].length} characters. Keep each tip to ${READY_MADE_TIP_MAX_CHARS}.` };
  }
  return { ok: true, tips: tips.length ? tips : null };
}

export type ReadyMadeCoverCredit = { author?: string | null; licence?: string | null; source?: string | null };

/** Which of the three credits are missing, in the order the picker shows them. */
export function missingCoverCredits(credit: ReadyMadeCoverCredit | null | undefined): Array<"author" | "licence" | "source"> {
  return (["author", "licence", "source"] as const).filter((k) => blank(credit?.[k]) === null);
}

/** True when a cover may be used: a photo link and all three credits. */
export const READY_MADE_COVER_MISSING = "Add a cover photo with its credit.";
export const READY_MADE_NO_COVER_YET = "No cover yet. You need one to publish.";

/** Does the listing have a cover with its photographer, license and source? */
export function readyMadeCoverReady(row: {
  heroImageUrl?: unknown; heroImageAuthor?: unknown; heroImageLicence?: unknown; heroImageSource?: unknown;
} | null | undefined): boolean {
  const has = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  return has(row?.heroImageUrl) && has(row?.heroImageAuthor) && has(row?.heroImageLicence) && has(row?.heroImageSource);
}

/** The publish gate's cover line, or null when the listing has a credited cover. */
export function readyMadeCoverLine(row: Parameters<typeof readyMadeCoverReady>[0]): { requirement: "hero"; message: string } | null {
  return readyMadeCoverReady(row) ? null : { requirement: "hero", message: READY_MADE_COVER_MISSING };
}

export function coverCreditComplete(credit: ReadyMadeCoverCredit | null | undefined): boolean {
  return missingCoverCredits(credit).length === 0;
}
