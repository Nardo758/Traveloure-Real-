/**
 * The ready-made build standard, as the author sees it (board-ready-made-builder round 2, part 8): the quality score
 * and the 13 standard items. Every status, line and number is the server's own evaluation
 * (`@shared/ready-made-build-standard`, sent on the readiness read); nothing here restates a rule.
 */
import {
  scoreNeeded,
  scoreOutOf,
  STANDARD_COPY,
  STANDARD_STATUS_LABEL,
  type BuildStandardResult,
  type StandardItem,
  type StandardLine,
  type StandardStatus,
} from "@shared/ready-made-build-standard";
import { TITLE_FONT } from "@/lib/title-font";

const TONE: Record<StandardStatus, { bar: string; wash: string; ink: string }> = {
  met: { bar: "#0F766E", wash: "#ECF6F4", ink: "#134E4A" },
  missing: { bar: "#B91C1C", wash: "#FDF1F0", ink: "#7F1D1D" },
  check: { bar: "#B45309", wash: "#FEF7E6", ink: "#78350F" },
};
const INK = "#111827";
const MUTED = "#6B7280";
const LINE = "#D1D5DB";

function ItemCard({ item, onJump }: { item: StandardItem; onJump: (line: StandardLine) => void }) {
  const tone = TONE[item.status];
  return (
    <div
      data-testid={`standard-item-${item.key}`}
      data-status={item.status}
      style={{ display: "flex", gap: 10, background: tone.wash, borderLeft: `3px solid ${tone.bar}`, borderRadius: 6, padding: "8px 10px", fontSize: 12, lineHeight: 1.45, color: INK }}
    >
      <span style={{ flex: "0 0 52px", fontWeight: 700, color: tone.ink }}>{STANDARD_STATUS_LABEL[item.status]}</span>
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        <strong>{item.label}.</strong>{" "}
        {item.lines.length === 0 ? item.metLine : null}
        {item.lines.map((line, i) => (
          <span key={i} style={{ display: i === 0 ? "inline" : "block", marginTop: i === 0 ? 0 : 3 }}>
            {line.message}
            {line.action ? (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => onJump(line)}
                  data-testid={`button-standard-jump-${item.key}-${i}`}
                  style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, color: INK, textDecoration: "underline", cursor: "pointer" }}
                >
                  {line.action}
                </button>
              </>
            ) : null}
          </span>
        ))}
      </span>
    </div>
  );
}

export function BuildStandardMeter({ standard, onJump }: { standard: BuildStandardResult; onJump: (line: StandardLine) => void }) {
  const must = standard.items.filter((i) => !i.scored);
  const scored = standard.items.filter((i) => i.scored);
  const pct = Math.max(0, Math.min(100, standard.score));
  const card: React.CSSProperties = { border: `1px solid ${LINE}`, borderRadius: 10, padding: 12, background: "white" };
  const heading: React.CSSProperties = { fontSize: 11.5, color: MUTED, margin: "10px 0 6px" };
  return (
    <div data-testid="build-standard" style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
      <div style={card} data-testid="quality-score">
        <div style={{ fontSize: 11.5, fontWeight: 700, color: MUTED }}>{STANDARD_COPY.scoreTitle}</div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "4px 12px", marginTop: 2 }}>
          <span data-testid="text-quality-score" style={{ fontSize: 24, fontWeight: 800, color: standard.scoreMet ? TONE.met.bar : TONE.missing.bar, fontFamily: TITLE_FONT }}>
            {scoreOutOf(standard.score)}
          </span>
          <span data-testid="text-quality-needed" style={{ fontSize: 12, color: INK }}>{scoreNeeded(standard.minimumScore)}</span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label={STANDARD_COPY.scoreTitle}
          style={{ position: "relative", height: 6, borderRadius: 3, background: "#E5E7EB", marginTop: 8 }}
        >
          <div style={{ width: `${pct}%`, height: "100%", borderRadius: 3, background: standard.scoreMet ? TONE.met.bar : TONE.missing.bar }} />
          <div aria-hidden style={{ position: "absolute", top: -4, left: `${Math.max(0, Math.min(100, standard.minimumScore))}%`, width: 2, height: 14, background: INK }} />
        </div>
        <p style={{ fontSize: 11, color: MUTED, margin: "8px 0 0", lineHeight: 1.45 }}>{STANDARD_COPY.scoreRule}</p>
      </div>

      <div style={card}>
        <div style={{ fontSize: 11.5, color: INK }}>
          <strong>{STANDARD_COPY.title}</strong>
          <span style={{ color: MUTED }}>
            {" "}{STANDARD_STATUS_LABEL.met} {"·"} {STANDARD_STATUS_LABEL.missing} {"·"} {STANDARD_STATUS_LABEL.check}
          </span>
        </div>
        <div style={heading}>{STANDARD_COPY.mustHeading}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-testid="standard-must">
          {must.map((i) => <ItemCard key={i.key} item={i} onJump={onJump} />)}
        </div>
        <div style={heading}>{STANDARD_COPY.scoredHeading}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-testid="standard-scored">
          {scored.map((i) => <ItemCard key={i.key} item={i} onJump={onJump} />)}
        </div>
      </div>
    </div>
  );
}
