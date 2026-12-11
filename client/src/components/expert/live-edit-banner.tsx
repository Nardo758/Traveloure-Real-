/**
 * The author's banner on a live ready-made (board-ready-made-builder round 2, answer 1; R47, R48, R50, R56).
 *
 * It draws what the server said about the edit (`listing.liveEdit`) and derives nothing: the approved version stays
 * on sale while an edit waits, and a returned edit shows our team's message.
 */
import { LIVE_EDIT_COPY, type LiveEditState } from "@shared/ready-made-live-edit";

export interface LiveEditInfo {
  state: LiveEditState;
  changes: string[];
  message: string | null;
}

const TONE: Record<LiveEditState, { bg: string; border: string; fg: string }> = {
  none: { bg: "#F0FDF4", border: "#BBF7D0", fg: "#15803D" },
  pending: { bg: "#FFFBEB", border: "#FDE68A", fg: "#92400E" },
  rejected: { bg: "#FEF2F2", border: "#FCA5A5", fg: "#991B1B" },
};

export function LiveEditBanner({ liveEdit }: { liveEdit: LiveEditInfo | null | undefined }) {
  const state: LiveEditState = liveEdit?.state ?? "none";
  const tone = TONE[state];
  const headline = state === "pending" ? LIVE_EDIT_COPY.inReview : state === "rejected" ? LIVE_EDIT_COPY.changesAsked : LIVE_EDIT_COPY.liveNote;
  return (
    <div
      data-testid="banner-live-edit"
      data-state={state}
      role="status"
      style={{ background: tone.bg, border: `1px solid ${tone.border}`, borderRadius: 10, padding: "9px 11px", marginBottom: 14, fontSize: 11.5, lineHeight: 1.5, color: tone.fg }}
    >
      <div style={{ fontWeight: 700 }} data-testid="text-live-edit-headline">{headline}</div>
      {state === "pending" && (
        <>
          <div data-testid="text-live-edit-waits">{LIVE_EDIT_COPY.waits}</div>
          {liveEdit && liveEdit.changes.length > 0 && (
            <div style={{ marginTop: 4 }} data-testid="text-live-edit-changes">
              {LIVE_EDIT_COPY.changedHeading}: {liveEdit.changes.join(", ")}
            </div>
          )}
        </>
      )}
      {state === "rejected" && liveEdit?.message && (
        <div style={{ marginTop: 6, background: "white", border: `1px solid ${tone.border}`, borderRadius: 7, padding: "6px 8px" }} data-testid="text-live-edit-message">
          <div style={{ fontSize: 10.5, fontWeight: 700 }}>{LIVE_EDIT_COPY.messageHeading}</div>
          <div style={{ whiteSpace: "pre-wrap" }}>{liveEdit.message}</div>
        </div>
      )}
      <div style={{ marginTop: 4 }} data-testid="text-live-edit-bought">{LIVE_EDIT_COPY.boughtUnchanged}</div>
    </div>
  );
}
