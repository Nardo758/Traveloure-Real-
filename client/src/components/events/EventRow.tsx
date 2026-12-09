/**
 * EventRow — THE one event row (SH-1 Launch item 13; architect ruling, Oct 22, 2026: one exported EventRow across
 * surfaces, after the Oct 3 ruling "one row component"; ledger `2026-10-22-sh1-launch-pr5`). The /events "What's on"
 * rows, the landing strip's cards, the event page's "More in <city>" rows and the PlanEntry event picker all render it.
 *
 * One layout: the photo block only when the row has a photo (Q13.3: no fallback photo ⇒ no photo block, never an
 * empty frame), then the DateBlock and the countdown chip on every row (Q13.2), the tag, the title, the row's lines and
 * its actions. English only (Q13.1: `venue_local` after launch). Each surface passes its own words and test-id prefix;
 * the row derives nothing.
 */
import type { ReactNode } from "react";
import * as React from "react";
import { useState } from "react";
import { Link } from "wouter";
import { DateBlock } from "./DateBlock";

import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
const MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export interface EventRowLine {
  text: string;
  /** Full test id for this line, when a surface pins it. */
  testId?: string;
  tone?: "ink" | "muted";
}

export interface EventRowProps {
  /** "row" is the shared four-surface row; "card" is the landing strip's fixed-zone card. */
  layout?: "row" | "card";
  /** The row's id inside its test ids (`${testIdPrefix}-${id}`, `${testIdPrefix}-countdown-${id}`, …). */
  id: string;
  testIdPrefix: string;
  /** Local first date, YYYY-MM-DD — the DateBlock. */
  firstDate: string;
  /** The countdown chip; null/absent ⇒ no chip (a row whose payload carries no countdown says nothing). */
  countdown?: string | null;
  tag?: string | null;
  title: string;
  lines?: readonly EventRowLine[];
  photo?: { src: string; credit?: ReactNode } | null;
  /** Card layout: the approved hook line (already resolved by the strip). */
  hook?: string | null;
  /** Card layout: the icon drawn in the no-photo header. */
  noPhotoIcon?: ReactNode;
  /** Card layout: 88px header, and no credit strip, when no card in the strip has a photo. */
  compactHeader?: boolean;
  actions?: ReactNode;
  /** The whole row links here (the event page's "More in <city>"). */
  href?: string;
  /** The whole row is a choice (the PlanEntry picker); `selectTestId` names the button. */
  onSelect?: () => void;
  selectTestId?: string;
}

export function EventRow({ layout = "row", id, testIdPrefix, firstDate, countdown, tag, title, lines = [], photo, hook, noPhotoIcon, compactHeader = false, actions, href, onSelect, selectTestId }: EventRowProps) {
  // No-photo rule (§13): a photo URL that fails to load draws no block at all, never a blank 130px frame.
  const [photoFailed, setPhotoFailed] = useState(false);

  if (layout === "card") {
    const hasPhoto = Boolean(photo?.src) && !photoFailed;
    return (
      <article
        className="flex h-full flex-col overflow-hidden rounded-[14px] border bg-white shadow-[0_1px_2px_rgba(31,39,51,0.04),0_4px_14px_rgba(31,39,51,0.05)]"
        style={{ borderColor: "var(--earn-border)" }}
        data-testid={`${testIdPrefix}-${id}`}
      >
        <div className={compactHeader ? "relative h-[88px] w-full shrink-0 overflow-hidden" : "relative aspect-[16/9] w-full shrink-0 overflow-hidden"} style={{ background: hasPhoto ? undefined : "#F4F1E9" }}>
          {hasPhoto ? (
            <img src={photo!.src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover object-center" loading="lazy" onError={() => setPhotoFailed(true)} />
          ) : (
            <div className="flex h-full w-full items-center justify-center" aria-hidden="true" style={{ color: "var(--earn-navy)", opacity: 0.55 }}>
              {noPhotoIcon ?? null}
            </div>
          )}
          {countdown && (
            <span
              className="absolute left-2.5 top-2.5 rounded-[6px] border bg-white px-[7px] py-[3px] text-[9.5px] uppercase tracking-[0.08em]"
              style={{ fontFamily: MONO, color: "var(--earn-ink)", borderColor: "var(--earn-border)" }}
              data-testid={`${testIdPrefix}-countdown-${id}`}
            >
              {countdown}
            </span>
          )}
        </div>
        {!compactHeader && (
          <p className="h-4 shrink-0 truncate px-3.5 pt-1 text-[9.5px] leading-none" style={{ fontFamily: MONO, color: "var(--earn-muted)" }} data-testid={`${testIdPrefix}-credit-${id}`}>
            {hasPhoto ? photo?.credit ?? null : null}
          </p>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-3.5 pb-3.5 pt-2">
          <span className="line-clamp-2 min-h-[2.4em] text-[17px] font-semibold leading-[1.2]" style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}>
            {title}
          </span>
          <span className="truncate text-[12.5px] leading-[1.3]" style={{ color: "var(--earn-ink)" }}>
            {lines[0]?.text ?? ""}
          </span>
          <span className="line-clamp-2 min-h-[2.7em] text-[12.5px] leading-[1.35]" style={{ color: "var(--earn-muted)" }}>
            {(hook ?? "").trim()}
          </span>
          {actions && <div className="mt-auto flex gap-1 pt-2">{actions}</div>}
        </div>
      </article>
    );
  }

  const chip = countdown ? (
    <span
      className="self-start rounded-[6px] border px-[7px] py-[3px] text-[9.5px] uppercase tracking-[0.08em]"
      style={{ fontFamily: MONO, color: "var(--earn-ink)", borderColor: "var(--earn-border)", background: "var(--earn-card)" }}
      data-testid={`${testIdPrefix}-countdown-${id}`}
    >
      {countdown}
    </span>
  ) : null;
  const inner = (
    <>
      {photo && !photoFailed && (
        <>
          <div className="relative h-[130px]">
            <img src={photo.src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" loading="lazy" onError={() => setPhotoFailed(true)} />
          </div>
          {photo.credit && (
            <p className="px-3 pt-1 text-[9px] text-muted-foreground" style={{ fontFamily: MONO }} data-testid={`${testIdPrefix}-credit-${id}`}>
              {photo.credit}
            </p>
          )}
        </>
      )}
      <div className="flex gap-3 p-3">
        <DateBlock date={firstDate} testId={`${testIdPrefix}-date-${id}`} />
        <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
          {chip}
          {tag && (
            <span className="text-[10px] uppercase tracking-[0.1em]" style={{ fontFamily: MONO, color: "var(--earn-teal-ink)" }} data-testid={`${testIdPrefix}-tag-${id}`}>
              {tag}
            </span>
          )}
          <span className="text-[16px] font-semibold leading-tight" style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}>
            {title}
          </span>
          {lines.map((l, i) => (
            <span key={i} className="text-[12.5px] break-words" style={{ color: l.tone === "muted" ? "var(--earn-muted)" : "var(--earn-ink)" }} data-testid={l.testId}>
              {l.text}
            </span>
          ))}
          {actions && <div className="mt-1 flex flex-wrap items-center gap-3">{actions}</div>}
        </div>
      </div>
    </>
  );
  const frame = "flex flex-col overflow-hidden rounded-[12px] border text-left";
  const style = { borderColor: "var(--earn-border)", background: "var(--earn-card)" };
  if (href) {
    return (
      <Link href={href} className={`${frame} hover:bg-black/[0.02]`} style={style} data-testid={`${testIdPrefix}-${id}`}>
        {inner}
      </Link>
    );
  }
  if (onSelect) {
    return (
      <button type="button" onClick={onSelect} className={`${frame} w-full hover:bg-[#FAFAF8]`} style={style} data-testid={selectTestId ?? `${testIdPrefix}-${id}`}>
        {inner}
      </button>
    );
  }
  return (
    <article className={frame} style={style} data-testid={`${testIdPrefix}-${id}`}>
      {inner}
    </article>
  );
}
