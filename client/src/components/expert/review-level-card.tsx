/**
 * The author's review level, the monthly check's warning and the paused state (board-ready-made-builder round 2;
 * R86 to R103). Everything drawn is the server's answer: the level from the one derived read, the check's standing
 * from the listing, and the failing lines from the readiness read. Nothing is computed here.
 */
import { useQuery } from "@tanstack/react-query";
import {
  pausedBecauseLine, RECHECK_COPY, recheckWarningLine, REVIEW_LEVEL_COPY, reviewProgressLine,
  type RecheckState, type ReviewLevelResult,
} from "@shared/ready-made-review-level";

export const REVIEW_LEVEL_QUERY_KEY = ["/api/expert/ready-made/review-level"] as const;

export interface RecheckInfo {
  state: RecheckState;
  warnedAt: string | null;
  deadline: string | null;
  pausedAt: string | null;
  pausedReason: string | null;
  editWaiting: boolean;
}

const LINE = "#E5E7EB";
const INK = "#111827";
const MUTED = "#6B7280";

export function ReviewLevelCard() {
  const { data } = useQuery<ReviewLevelResult>({ queryKey: REVIEW_LEVEL_QUERY_KEY });
  if (!data) return null;
  const light = data.level === "light";
  return (
    <div data-testid="card-review-level" data-level={data.level} style={{ border: `1px solid ${LINE}`, borderRadius: 10, padding: 12, background: "white", marginBottom: 12, fontSize: 11.5, lineHeight: 1.5, color: INK }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 8px" }}>
        <span style={{ fontWeight: 700, color: MUTED }}>{REVIEW_LEVEL_COPY.heading}</span>
        <span data-testid="badge-review-level" style={{ fontWeight: 700, borderRadius: 999, padding: "1px 9px", border: `1px solid ${light ? "#0F766E" : LINE}`, color: light ? "#0F766E" : INK, background: light ? "#F0FDFA" : "#F9FAFB" }}>
          {light ? REVIEW_LEVEL_COPY.light : REVIEW_LEVEL_COPY.full}
        </span>
      </div>
      <div style={{ marginTop: 4 }} data-testid="text-review-level-line">{light ? REVIEW_LEVEL_COPY.lightLine : REVIEW_LEVEL_COPY.fullLine}</div>
      {light ? (
        <div style={{ marginTop: 4, color: MUTED }} data-testid="text-review-level-back">{REVIEW_LEVEL_COPY.backToFull}</div>
      ) : (
        <>
          <div style={{ marginTop: 4, color: MUTED }} data-testid="text-review-level-earn">{REVIEW_LEVEL_COPY.howToEarn}</div>
          <div style={{ marginTop: 4, fontWeight: 600 }} data-testid="text-review-level-progress">{reviewProgressLine(data)}</div>
          {!data.reviewedSinceResetMet && <div style={{ marginTop: 4, color: MUTED }} data-testid="text-review-level-reset">{REVIEW_LEVEL_COPY.afterReset}</div>}
        </>
      )}
    </div>
  );
}

export function RecheckBanner({ recheck, failures, onAsk, asking, askResult }: {
  recheck: RecheckInfo | null | undefined;
  failures: ReadonlyArray<{ message: string }>;
  onAsk: () => void;
  asking: boolean;
  askResult: string | null;
}) {
  if (!recheck || recheck.state === "ok") return null;
  const paused = recheck.state === "paused";
  const tone = paused ? { bg: "#FEF2F2", border: "#FCA5A5", fg: "#991B1B" } : { bg: "#FFFBEB", border: "#FDE68A", fg: "#92400E" };
  return (
    <div data-testid="banner-recheck" data-state={recheck.state} role="alert" style={{ background: tone.bg, border: `1px solid ${tone.border}`, borderRadius: 10, padding: "9px 11px", marginBottom: 14, fontSize: 11.5, lineHeight: 1.5, color: tone.fg }}>
      {paused ? (
        <>
          <div style={{ fontWeight: 700 }} data-testid="text-paused-line">{RECHECK_COPY.pausedLine}</div>
          <div data-testid="text-paused-because">
            {recheck.pausedReason === "reviewer" ? RECHECK_COPY.pausedByReviewer : pausedBecauseLine(recheck.pausedAt, failures.length)}
          </div>
          {failures.length > 0 && (
            <ul style={{ margin: "6px 0 0", paddingLeft: 16 }} data-testid="list-recheck-failures">
              {failures.map((f, i) => <li key={i}>{f.message}</li>)}
            </ul>
          )}
          <div style={{ marginTop: 6 }}>{recheck.editWaiting ? RECHECK_COPY.askedFull : RECHECK_COPY.fixThese}</div>
          {!recheck.editWaiting && (
            <button
              type="button"
              onClick={onAsk}
              disabled={asking}
              data-testid="button-ask-back-on-sale"
              style={{ marginTop: 8, background: "white", border: `1px solid ${tone.fg}`, borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: tone.fg, cursor: asking ? "wait" : "pointer" }}
            >
              {RECHECK_COPY.askBack}
            </button>
          )}
          {askResult && <div style={{ marginTop: 6, fontWeight: 600 }} data-testid="text-ask-result">{askResult}</div>}
        </>
      ) : (
        <>
          {failures.length === 0 ? (
            <div style={{ fontWeight: 700 }} data-testid="text-recheck-warning-0">{recheckWarningLine("A stop needs fixing.", recheck.deadline)}</div>
          ) : failures.map((f, i) => (
            <div key={i} style={{ fontWeight: i === 0 ? 700 : 400, marginTop: i === 0 ? 0 : 3 }} data-testid={`text-recheck-warning-${i}`}>
              {recheckWarningLine(f.message, recheck.deadline)}
            </div>
          ))}
          {recheck.editWaiting && <div style={{ marginTop: 4 }} data-testid="text-recheck-edit-waiting">{RECHECK_COPY.editWaiting}</div>}
        </>
      )}
    </div>
  );
}
