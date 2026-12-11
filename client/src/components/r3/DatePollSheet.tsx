/**
 * The owner's date poll sheet (board-group-date-polls, views 1 and 3): start a poll, read the results, add or
 * remove options, and "Use these dates".
 *
 * Every rule is the server's. This file draws the owner read (`GET /api/trips/:tripId/date-poll`) and sends the
 * owner's presses; which option leads, which one a booked stop refuses and how many stops would move all arrive
 * resolved. The two views are pure props, so a test can render them with no network.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { SheetFrame } from "@/components/r3/FactSheets";
import { apiRequest } from "@/lib/queryClient";
import { DATE_POLL_MAX_OPTIONS, type DatePollOptionInput, type DatePollOwnerView } from "@shared/date-poll";
import {
  DATE_POLL_COPY as COPY,
  DATE_POLL_DRAFT_COPY as DRAFT,
  EMPTY_POLL_DRAFT_OPTION,
  pollCanAddRow,
  pollCountsLine,
  pollDeadlineIso,
  pollDeadlineLabel,
  pollDraftProblem,
  pollDraftToOptions,
  pollLeaderTag,
  pollOptionDays,
  pollOptionLabel,
  pollOptionRemovable,
  pollOwnerError,
  pollPickState,
  type PollDraftOption,
} from "@/lib/date-poll";

const FIELD = "h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-[13px] text-foreground";
const LABEL = "mb-1 block text-[11.5px] text-muted-foreground";
const PRIMARY = "flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-[14px] font-semibold text-white disabled:opacity-40";
const SECONDARY = "flex min-h-11 w-full items-center justify-center rounded-xl border px-3 text-[13px] font-medium disabled:opacity-40";

function OptionFields({
  row,
  oneDay,
  onChange,
  idPrefix,
}: {
  row: PollDraftOption;
  oneDay: boolean;
  onChange: (next: PollDraftOption) => void;
  idPrefix: string;
}) {
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <label className={LABEL} htmlFor={`${idPrefix}-start`}>{oneDay ? COPY.date : COPY.firstDay}</label>
        <input
          id={`${idPrefix}-start`}
          type="date"
          value={row.startDate}
          onChange={(e) => onChange({ ...row, startDate: e.target.value })}
          className={FIELD}
          style={{ borderColor: BOARD_LINE }}
          data-testid="poll-option-start"
        />
      </div>
      <div className="min-w-0 flex-1">
        <label className={LABEL} htmlFor={`${idPrefix}-end`}>{oneDay ? COPY.time : COPY.lastDay}</label>
        {oneDay ? (
          <input
            id={`${idPrefix}-end`}
            type="time"
            value={row.startTime}
            onChange={(e) => onChange({ ...row, startTime: e.target.value })}
            className={FIELD}
            style={{ borderColor: BOARD_LINE }}
            data-testid="poll-option-time"
          />
        ) : (
          <input
            id={`${idPrefix}-end`}
            type="date"
            value={row.endDate}
            min={row.startDate || undefined}
            onChange={(e) => onChange({ ...row, endDate: e.target.value })}
            className={FIELD}
            style={{ borderColor: BOARD_LINE }}
            data-testid="poll-option-end"
          />
        )}
      </div>
    </div>
  );
}

/** View 1: the start form. */
export function DatePollStartView({
  rows,
  oneDay,
  deadline,
  hasBookedStop,
  busy = false,
  error = null,
  onRows,
  onDeadline,
  onStart,
}: {
  rows: readonly PollDraftOption[];
  oneDay: boolean;
  deadline: string;
  hasBookedStop: boolean;
  busy?: boolean;
  error?: string | null;
  onRows?: (rows: PollDraftOption[]) => void;
  onDeadline?: (day: string) => void;
  onStart?: () => void;
}) {
  const problem = pollDraftProblem(rows, oneDay);
  const repeated = problem === COPY.sameOptions;
  return (
    <div data-testid="poll-start" data-poll-mode={oneDay ? "occasion" : "trip"}>
      <p className="mt-1 text-[13px] text-muted-foreground">{COPY.intro}</p>
      <div className="mt-3 space-y-2">
        {rows.map((row, i) => {
          const days = oneDay ? 0 : pollOptionDays(row);
          return (
            <div key={i} className="rounded-xl border bg-card p-3" style={{ borderColor: BOARD_LINE }} data-testid="poll-option-row">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }}>{COPY.option(i + 1)}</p>
                {rows.length > 2 ? (
                  <button
                    type="button"
                    className="min-h-9 text-[12px] text-muted-foreground underline underline-offset-2"
                    onClick={() => onRows?.(rows.filter((_, k) => k !== i))}
                    data-testid="poll-option-remove"
                  >
                    {COPY.remove}
                  </button>
                ) : null}
              </div>
              <OptionFields row={row} oneDay={oneDay} idPrefix={`poll-row-${i}`} onChange={(next) => onRows?.(rows.map((r, k) => (k === i ? next : r)))} />
              {days > 0 ? <p className="mt-1.5 text-[11.5px] text-muted-foreground" data-testid="poll-option-days">{COPY.days(days)}</p> : null}
            </div>
          );
        })}
      </div>
      {pollCanAddRow(rows.length) ? (
        <button
          type="button"
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-dashed text-[13px] text-muted-foreground"
          style={{ borderColor: BOARD_LINE }}
          onClick={() => onRows?.([...rows, { ...EMPTY_POLL_DRAFT_OPTION }])}
          data-testid="poll-add-row"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {COPY.addOption}
        </button>
      ) : null}
      <div className="mt-3">
        <label className={LABEL} htmlFor="poll-deadline">{COPY.deadline}</label>
        <input
          id="poll-deadline"
          type="date"
          value={deadline}
          aria-description={COPY.noDeadline}
          onChange={(e) => onDeadline?.(e.target.value)}
          className={FIELD}
          style={{ borderColor: BOARD_LINE }}
          data-testid="poll-deadline"
        />
        {!deadline ? <p className="mt-1 text-[11.5px] text-muted-foreground" data-testid="poll-no-deadline">{COPY.noDeadline}</p> : null}
      </div>
      <p className="mt-3 text-[12px] text-muted-foreground">{COPY.namesNote}</p>
      {hasBookedStop ? (
        <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="poll-booked-warning">{COPY.bookedWarning}</p>
      ) : null}
      {repeated ? <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="poll-same-options">{COPY.sameOptions}</p> : null}
      {error ? <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="poll-error">{error}</p> : null}
      <button
        type="button"
        className={`${PRIMARY} mt-3`}
        style={{ backgroundColor: BOARD_INK }}
        disabled={busy || problem !== null}
        onClick={onStart}
        data-testid="poll-start-submit"
      >
        {COPY.startAndCopy}
      </button>
      {problem && !repeated ? <p className="mt-1.5 text-[12px] text-muted-foreground" data-testid="poll-start-problem">{problem}</p> : null}
    </div>
  );
}

/** View 3: results, the confirm step, and live editing of the options. */
export function DatePollResultsView({
  poll,
  oneDay,
  confirmId = null,
  busy = false,
  error = null,
  copied = false,
  onUse,
  onConfirm,
  onCancel,
  onRemove,
  onAdd,
  onCloseNoPick,
  onCopy,
}: {
  poll: DatePollOwnerView;
  oneDay: boolean;
  /** The option whose confirm step is open. */
  confirmId?: string | null;
  busy?: boolean;
  error?: string | null;
  copied?: boolean;
  onUse?: (optionId: string) => void;
  onConfirm?: (optionId: string) => void;
  onCancel?: () => void;
  onRemove?: (optionId: string) => void;
  onAdd?: (option: DatePollOptionInput) => void;
  onCloseNoPick?: () => void;
  onCopy?: () => void;
}) {
  const [adding, setAdding] = useState<PollDraftOption | null>(null);
  const deadline = pollDeadlineLabel(poll.closesAt);
  const added = adding ? pollDraftToOptions([adding], oneDay)[0] : undefined;
  const confirming = confirmId ? poll.options.find((o) => o.id === confirmId) : undefined;

  if (confirming) {
    return (
      <div className="mt-3 rounded-xl border p-4" style={{ borderColor: BOARD_INK }} data-testid="poll-confirm">
        <p className="text-[15px] font-semibold" style={{ color: BOARD_INK }}>{COPY.confirmTitle(pollOptionLabel(confirming))}</p>
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          {confirming.movedStops > 0 ? `${COPY.movedToIdeas(confirming.movedStops)} ` : ""}
          {DRAFT.guestsSeePicked}
        </p>
        {error ? <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="poll-error">{error}</p> : null}
        <div className="mt-3 flex gap-2">
          <button type="button" className={SECONDARY} style={{ borderColor: BOARD_LINE, color: BOARD_INK }} onClick={onCancel} disabled={busy} data-testid="poll-confirm-cancel">
            {COPY.cancel}
          </button>
          <button type="button" className={PRIMARY} style={{ backgroundColor: BOARD_INK }} onClick={() => onConfirm?.(confirming.id)} disabled={busy} data-testid="poll-confirm-use">
            {COPY.useDates}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="poll-results" data-poll-state={poll.state}>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[12px] text-muted-foreground">
        <span data-testid="poll-voter-count">{COPY.peopleVoted(poll.voterCount)}</span>
        {deadline ? <span data-testid="poll-deadline-line">{poll.state === "voting_closed" ? COPY.ownerClosed(deadline) : COPY.ownerCloses(deadline)}</span> : null}
      </div>
      {poll.voterCount === 0 ? <p className="mt-2 rounded-xl border p-3 text-[13px] text-muted-foreground" style={{ borderColor: BOARD_LINE }} data-testid="poll-no-votes">{COPY.noVotes}</p> : null}
      {poll.leader.kind === "tied" ? <p className="mt-2 rounded-xl border p-3 text-[13px] font-medium" style={{ borderColor: BOARD_LINE, color: BOARD_INK }} data-testid="poll-tied">{COPY.tied}</p> : null}
      <div className="mt-2 space-y-2">
        {poll.options.map((option) => {
          const tag = pollLeaderTag(poll, option.id, "owner");
          const pick = pollPickState(poll, option);
          const total = Math.max(1, option.yes + option.maybe + option.no);
          return (
            <div
              key={option.id}
              className="rounded-xl border bg-card p-3"
              style={tag ? { borderColor: "var(--r3-optimize-cta)", boxShadow: "inset 0 0 0 1px var(--r3-optimize-cta)" } : { borderColor: BOARD_LINE }}
              data-testid="poll-result-option"
              data-option-id={option.id}
              data-leading={tag ? "true" : undefined}
              data-blocked={option.blocked ? "true" : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <p className="text-[14.5px] font-semibold" style={{ color: BOARD_INK }} data-testid="poll-result-when">
                  {pollOptionLabel(option)}
                  {tag ? <span className="ml-1.5 inline-block rounded-full px-2 py-0.5 align-middle text-[10.5px] font-semibold" style={{ backgroundColor: "var(--r3-board-fill)", color: "var(--r3-optimize-cta)" }} data-testid="poll-leading-tag">{tag}</span> : null}
                </p>
                {pollOptionRemovable(poll, option) ? (
                  <button type="button" className="min-h-9 text-[12px] text-muted-foreground underline underline-offset-2" onClick={() => onRemove?.(option.id)} disabled={busy} data-testid="poll-result-remove">
                    {COPY.remove}
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <i className="block h-full" style={{ width: `${(option.yes * 100) / total}%`, backgroundColor: BOARD_INK }} />
                <i className="block h-full bg-muted-foreground/40" style={{ width: `${(option.maybe * 100) / total}%` }} />
              </div>
              <p className="mt-1.5 text-[12px] text-muted-foreground" data-testid="poll-result-counts">{pollCountsLine(option)}</p>
              {option.yesNames.length > 0 ? <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="poll-result-names">{COPY.yesNames(option.yesNames)}</p> : null}
              {option.maybeNames.length > 0 ? <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="poll-result-maybe-names">{DRAFT.maybeNames(option.maybeNames)}</p> : null}
              {option.noNames.length > 0 ? <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="poll-result-cant-names">{DRAFT.cantNames(option.noNames)}</p> : null}
              {!option.blocked && option.movedStops > 0 ? <p className="mt-1 text-[12px] text-muted-foreground" data-testid="poll-result-moved">{COPY.movedToIdeas(option.movedStops)}</p> : null}
              {pick.reason ? (
                <p className="mt-2 rounded-lg border px-3 py-2 text-[12.5px] text-[color:var(--coral-text)]" style={{ borderColor: "color-mix(in srgb, var(--coral-text) 35%, transparent)" }} data-testid="poll-result-blocked">
                  {pick.reason}
                </p>
              ) : null}
              <button
                type="button"
                className={`${tag ? PRIMARY : SECONDARY} mt-2`}
                style={tag ? { backgroundColor: BOARD_INK } : { borderColor: BOARD_LINE, color: BOARD_INK }}
                disabled={busy || pick.disabled}
                onClick={() => onUse?.(option.id)}
                data-testid="poll-use-dates"
              >
                {COPY.useDates}
              </button>
            </div>
          );
        })}
      </div>

      {poll.options.length < DATE_POLL_MAX_OPTIONS ? (
        adding ? (
          <div className="mt-2 rounded-xl border bg-card p-3" style={{ borderColor: BOARD_LINE }} data-testid="poll-add-form">
            <OptionFields row={adding} oneDay={oneDay} idPrefix="poll-add" onChange={setAdding} />
            <div className="mt-2 flex gap-2">
              <button type="button" className={SECONDARY} style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }} onClick={() => setAdding(null)}>
                {COPY.cancel}
              </button>
              <button
                type="button"
                className={PRIMARY}
                style={{ backgroundColor: BOARD_INK }}
                disabled={busy || !added}
                onClick={() => {
                  if (!added) return;
                  onAdd?.(added);
                  setAdding(null);
                }}
                data-testid="poll-add-submit"
              >
                {COPY.addOption}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-dashed text-[13px] text-muted-foreground"
            style={{ borderColor: BOARD_LINE }}
            onClick={() => setAdding({ ...EMPTY_POLL_DRAFT_OPTION })}
            data-testid="poll-add-option"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {COPY.addOption}
          </button>
        )
      ) : null}

      {error ? <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="poll-error">{error}</p> : null}
      <div className="mt-3 flex gap-2">
        <button type="button" className={SECONDARY} style={{ borderColor: BOARD_LINE, color: BOARD_INK }} onClick={onCopy} data-testid="poll-copy-link">
          {copied ? COPY.linkCopied : COPY.copyLink}
        </button>
        <button type="button" className={SECONDARY} style={{ borderColor: BOARD_LINE, color: BOARD_INK }} onClick={onCloseNoPick} disabled={busy} data-testid="poll-close-no-pick">
          {COPY.closeNoPick}
        </button>
      </div>
    </div>
  );
}

/** After the pick: the dates line, and the one-press offer to set the event's start time (ruling Q1). */
export function DatePollPickedView({
  range,
  offer,
  applied = false,
  busy = false,
  onApply,
}: {
  range: string;
  offer: { experienceId: string; startTime: string } | null;
  applied?: boolean;
  busy?: boolean;
  onApply?: () => void;
}) {
  return (
    <div data-testid="poll-picked">
      <p className="mt-2 rounded-xl border p-3 text-[13px]" style={{ borderColor: BOARD_LINE, color: BOARD_INK }} data-testid="poll-picked-line">{COPY.datesSet(range)}</p>
      {offer ? (
        <div className="mt-2 rounded-xl border p-3" style={{ borderColor: BOARD_LINE }} data-testid="poll-time-offer">
          <p className="text-[13px]" style={{ color: BOARD_INK }}>{applied ? DRAFT.eventTimeDone(offer.startTime) : DRAFT.eventTimeOffer(offer.startTime)}</p>
          {!applied ? (
            <button type="button" className={`${SECONDARY} mt-2`} style={{ borderColor: BOARD_LINE, color: BOARD_INK }} onClick={onApply} disabled={busy} data-testid="poll-time-apply">
              {DRAFT.eventTimeApply}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface OwnerState {
  poll: DatePollOwnerView | null;
  hasBookedStop: boolean;
}

async function send(method: string, url: string, body?: unknown): Promise<any> {
  try {
    return await (await apiRequest(method, url, body)).json();
  } catch (err) {
    // apiRequest throws "<status>: <body>"; the body carries the server's refusal code and sentence.
    const text = String((err as Error)?.message ?? "");
    const at = text.indexOf("{");
    let parsed: any = null;
    try {
      parsed = at >= 0 ? JSON.parse(text.slice(at)) : null;
    } catch {
      parsed = null;
    }
    throw Object.assign(new Error("date-poll"), { code: parsed?.error ?? null, serverMessage: parsed?.message ?? null });
  }
}

export function DatePollSheet({
  tripId,
  oneDay,
  onClose,
  onMoved,
}: {
  tripId: string;
  /** A one-day plan offers a date and a time; any longer plan offers date ranges. */
  oneDay: boolean;
  onClose: () => void;
  onMoved?: (moved: Array<{ id: string; title: string; dayNumber: number | null }>) => void;
}) {
  const queryClient = useQueryClient();
  const queryKey = [`/api/trips/${tripId}/date-poll`];
  const { data, isLoading } = useQuery<OwnerState>({
    queryKey,
    queryFn: async () => (await apiRequest("GET", `/api/trips/${tripId}/date-poll`)).json() as Promise<OwnerState>,
    retry: false,
  });
  const [rows, setRows] = useState<PollDraftOption[]>([{ ...EMPTY_POLL_DRAFT_OPTION }, { ...EMPTY_POLL_DRAFT_OPTION }]);
  const [deadline, setDeadline] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [started, setStarted] = useState(false);
  const [picked, setPicked] = useState<{ range: string; offer: { experienceId: string; startTime: string } | null } | null>(null);
  const [timeApplied, setTimeApplied] = useState(false);

  const fail = (err: any) => setError(err?.code === "booked_stop" && err?.serverMessage ? String(err.serverMessage) : pollOwnerError(err?.code));
  const setState = (next: OwnerState | { poll: DatePollOwnerView }) =>
    queryClient.setQueryData<OwnerState>(queryKey, (prev) => ({ hasBookedStop: prev?.hasBookedStop ?? false, ...next }));

  const copyLink = async (): Promise<boolean> => {
    try {
      // Turning the link on is idempotent: an existing link is returned as it is.
      const link = await send("POST", `/api/trips/${tripId}/share-link`);
      const url = link?.url ? new URL(String(link.url), window.location.origin).toString() : "";
      if (!url) return false;
      await navigator.clipboard?.writeText(url);
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/share-link`] });
      return true;
    } catch {
      return false;
    }
  };

  const start = useMutation({
    mutationFn: async () =>
      send("POST", `/api/trips/${tripId}/date-poll`, {
        options: pollDraftToOptions(rows, oneDay),
        ...(deadline ? { closesAt: pollDeadlineIso(deadline) } : {}),
      }) as Promise<OwnerState>,
    onSuccess: async (next) => {
      setError(null);
      setState(next);
      setStarted(await copyLink());
    },
    onError: fail,
  });
  const add = useMutation({
    mutationFn: async (option: DatePollOptionInput) => send("POST", `/api/trips/${tripId}/date-poll/options`, option),
    onSuccess: (next) => {
      setError(null);
      setState(next);
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (optionId: string) => send("DELETE", `/api/trips/${tripId}/date-poll/options/${encodeURIComponent(optionId)}`),
    onSuccess: (next) => {
      setError(null);
      setState(next);
    },
    onError: fail,
  });
  const pick = useMutation({
    mutationFn: async (optionId: string) => send("POST", `/api/trips/${tripId}/date-poll/pick`, { optionId }),
    onSuccess: (result) => {
      setError(null);
      setConfirmId(null);
      setState({ poll: result.poll });
      const option = result.poll?.picked ?? { startDate: result.startDate, endDate: result.endDate, startTime: null };
      setPicked({ range: pollOptionLabel(option), offer: result.eventTimeOffer ?? null });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      void queryClient.invalidateQueries({ queryKey: ["/api/trips"] });
      if (Array.isArray(result.movedStops) && result.movedStops.length > 0) onMoved?.(result.movedStops);
    },
    onError: (err: any) => {
      fail(err);
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  const closeNoPick = useMutation({
    mutationFn: async () => send("POST", `/api/trips/${tripId}/date-poll/close`, {}),
    onSuccess: () => {
      setError(null);
      onClose();
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: fail,
  });
  const applyTime = useMutation({
    mutationFn: async () => send("PATCH", `/api/user-experiences/${encodeURIComponent(picked?.offer?.experienceId ?? "")}`, { startTime: picked?.offer?.startTime }),
    onSuccess: () => {
      setTimeApplied(true);
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
    },
    onError: fail,
  });

  const busy = start.isPending || add.isPending || remove.isPending || pick.isPending || closeNoPick.isPending || applyTime.isPending;
  const poll = data?.poll ?? null;
  const open = !!poll && poll.state !== "closed";

  return (
    <SheetFrame title={open || picked ? COPY.ownerTitle : COPY.start} onClose={onClose} testId="r3-date-poll" width={440}>
      {isLoading ? <div className="mt-4 h-24 animate-pulse rounded-xl bg-muted" aria-busy="true" /> : null}
      {!isLoading && picked ? (
        <DatePollPickedView range={picked.range} offer={picked.offer} applied={timeApplied} busy={busy} onApply={() => applyTime.mutate()} />
      ) : null}
      {!isLoading && !picked && open && poll ? (
        <>
          {started ? <p className="mt-2 rounded-xl border p-3 text-[13px]" style={{ borderColor: BOARD_LINE, color: BOARD_INK }} data-testid="poll-started">{COPY.started}</p> : null}
          {data?.hasBookedStop ? <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="poll-booked-warning">{COPY.bookedWarning}</p> : null}
          <DatePollResultsView
            poll={poll}
            oneDay={oneDay}
            confirmId={confirmId}
            busy={busy}
            error={error}
            copied={copied}
            onUse={(id) => {
              setError(null);
              setConfirmId(id);
            }}
            onConfirm={(id) => pick.mutate(id)}
            onCancel={() => {
              setError(null);
              setConfirmId(null);
            }}
            onRemove={(id) => remove.mutate(id)}
            onAdd={(option) => add.mutate(option)}
            onCloseNoPick={() => closeNoPick.mutate()}
            onCopy={() => {
              void copyLink().then((ok) => {
                setCopied(ok);
                if (ok) window.setTimeout(() => setCopied(false), 2000);
              });
            }}
          />
        </>
      ) : null}
      {!isLoading && !picked && !open ? (
        <DatePollStartView
          rows={rows}
          oneDay={oneDay}
          deadline={deadline}
          hasBookedStop={data?.hasBookedStop === true}
          busy={busy}
          error={error}
          onRows={(next) => {
            setError(null);
            setRows(next);
          }}
          onDeadline={setDeadline}
          onStart={() => start.mutate()}
        />
      ) : null}
    </SheetFrame>
  );
}
