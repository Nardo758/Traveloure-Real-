/**
 * The guest's date poll on the public plan page (board-group-date-polls, views 2 and 4).
 *
 * Open: one card above the reply card. A guest gives a name, an optional email, and Yes, Maybe or Can't per
 * option. The first send returns an edit key once; it is kept in this browser, in a bucket named by the poll,
 * and travels only in `X-Plan-Share-Manage`, so the same browser can change its votes until voting closes.
 *
 * Closed: a read-only "Dates picked" card, or the one line that says no dates were picked.
 *
 * What a guest may see is decided by the server: counts always, Yes first names only when the owner's
 * "Show who's coming to guests" switch is on. This file renders what arrives and adds nothing to it.
 */
import { useEffect, useState } from "react";
import type { DatePollAnswer, DatePollView } from "@shared/date-poll";
import {
  DATE_POLL_COPY as COPY,
  DATE_POLL_DRAFT_COPY as DRAFT,
  POLL_VOTE_BUTTONS,
  loadGuestPoll,
  pollCountsLine,
  pollDeadlineLabel,
  pollLeaderTag,
  pollOptionLabel,
  pollVoteBody,
  pollVoteDraftFrom,
  pollVoteProblem,
  pollVotedYesToPick,
  sendGuestVotes,
  type GuestPollMine,
  type GuestPollState,
  type PollKeyStore,
  type PollVoteDraft,
} from "@/lib/date-poll";

const CARD = "mt-6 rounded-xl border border-border bg-card p-4";
const FIELD = "mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 text-[14px] text-foreground";

/** True when the server sent Yes names, which it does only with the owner's switch on. */
export function pollShowsNames(poll: Pick<DatePollView, "options">): boolean {
  return poll.options.some((option) => Array.isArray(option.yesNames));
}

/** View 2: the open poll. With `canVote` false it is the read-only "voting is closed" card. */
export function DatePollVoteView({
  poll,
  ownerName,
  planTitle,
  name = "",
  email = "",
  marketing = false,
  draft = {},
  hasKey = false,
  saved = false,
  busy = false,
  error = null,
  onName,
  onEmail,
  onMarketing,
  onAnswer,
  onSubmit,
}: {
  poll: DatePollView;
  ownerName: string;
  planTitle: string;
  name?: string;
  email?: string;
  marketing?: boolean;
  draft?: PollVoteDraft;
  /** This browser already voted, so the button changes the votes it sent. */
  hasKey?: boolean;
  saved?: boolean;
  busy?: boolean;
  error?: string | null;
  onName?: (value: string) => void;
  onEmail?: (value: string) => void;
  onMarketing?: (value: boolean) => void;
  onAnswer?: (optionId: string, answer: DatePollAnswer) => void;
  onSubmit?: () => void;
}) {
  const canVote = poll.state === "open";
  const deadline = pollDeadlineLabel(poll.closesAt);
  const namesShown = pollShowsNames(poll);
  const problem = pollVoteProblem({ name, draft, optionIds: poll.options.map((o) => o.id) });
  return (
    <section className={CARD} data-testid="plan-share-date-poll" data-poll-state={poll.state}>
      <h2 className="text-[17px] font-semibold text-foreground">{COPY.guestTitle}</h2>
      <p className="mt-1 text-[13px] text-muted-foreground" data-testid="date-poll-intro">
        {canVote ? COPY.guestIntro(ownerName, planTitle) : COPY.votingClosed(ownerName)}
        {canVote && deadline ? ` ${COPY.closesOn(deadline)}` : ""}
      </p>

      <div className="mt-3 space-y-2">
        {poll.options.map((option) => {
          const tag = pollLeaderTag(poll, option.id, "guest");
          return (
            <div key={option.id} className="rounded-xl border border-border p-3" data-testid="date-poll-option" data-option-id={option.id}>
              <p className="text-[14.5px] font-semibold text-foreground" data-testid="date-poll-when">
                {pollOptionLabel(option)}
                {tag ? (
                  <span className="ml-1.5 inline-block rounded-full bg-muted px-2 py-0.5 align-middle text-[10.5px] font-semibold text-foreground" data-testid="date-poll-leading">
                    {tag}
                  </span>
                ) : null}
              </p>
              {canVote ? (
                <div className="mt-2 flex overflow-hidden rounded-lg border border-border" role="group" aria-label={pollOptionLabel(option)}>
                  {POLL_VOTE_BUTTONS.map((button, i) => {
                    const on = draft[option.id] === button.answer;
                    return (
                      <button
                        key={button.answer}
                        type="button"
                        aria-pressed={on}
                        className={`min-h-11 flex-1 px-2 text-[13px] ${i > 0 ? "border-l border-border" : ""} ${on ? "bg-foreground font-semibold text-background" : "bg-card font-medium text-muted-foreground"}`}
                        onClick={() => onAnswer?.(option.id, button.answer)}
                        data-testid={`date-poll-vote-${button.answer}`}
                      >
                        {button.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <p className="mt-2 text-[12px] text-muted-foreground" data-testid="date-poll-counts">{pollCountsLine(option)}</p>
              {Array.isArray(option.yesNames) && option.yesNames.length > 0 ? (
                <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="date-poll-yes-names">{COPY.yesNames(option.yesNames)}</p>
              ) : null}
            </div>
          );
        })}
      </div>

      {canVote ? (
        <form
          className="mt-3 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit?.();
          }}
          data-testid="date-poll-form"
        >
          <label className="block text-[12px] text-muted-foreground">
            {COPY.yourName}
            <input value={name} onChange={(e) => onName?.(e.target.value)} maxLength={120} autoComplete="name" className={FIELD} data-testid="date-poll-name" />
          </label>
          <label className="mt-2 block text-[12px] text-muted-foreground">
            {COPY.email}
            <input type="email" value={email} onChange={(e) => onEmail?.(e.target.value)} maxLength={255} autoComplete="email" className={FIELD} data-testid="date-poll-email" />
          </label>
          <p className="mt-1 text-[12px] text-muted-foreground" data-testid="date-poll-email-note">{COPY.emailNote}</p>
          {email.trim() !== "" ? (
            <label className="mt-2 flex min-h-11 items-start gap-2 text-[12px] text-muted-foreground">
              <input type="checkbox" className="mt-0.5" checked={marketing} onChange={(e) => onMarketing?.(e.target.checked)} data-testid="date-poll-marketing" />
              <span>{COPY.marketing}</span>
            </label>
          ) : null}
          <p className="mt-2 text-[12px] text-muted-foreground" data-testid="date-poll-privacy">{namesShown ? COPY.privacyNames : COPY.privacyCounts}</p>
          {error ? <p className="mt-2 text-[12px] font-medium text-[color:var(--coral-text)]" role="alert" data-testid="date-poll-error">{error}</p> : null}
          {saved ? <p className="mt-2 text-[12px] font-medium text-foreground" role="status" data-testid="date-poll-saved">{COPY.saved}</p> : null}
          <button
            type="submit"
            className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl bg-foreground px-4 text-[14px] font-semibold text-background disabled:opacity-40"
            disabled={busy || problem !== null}
            data-testid="date-poll-submit"
          >
            {hasKey ? COPY.update : COPY.send}
          </button>
          {problem ? <p className="mt-1.5 text-[12px] text-muted-foreground" data-testid="date-poll-problem">{problem}</p> : null}
        </form>
      ) : null}
    </section>
  );
}

/** View 4: the closed poll. Read-only; late visitors see what the group chose. */
export function DatePollClosedView({
  poll,
  ownerName,
  votedYes = false,
}: {
  poll: DatePollView;
  ownerName: string;
  /** This browser's own vote on the picked option was Yes. */
  votedYes?: boolean;
}) {
  if (!poll.picked) {
    return (
      <section className={CARD} data-testid="plan-share-date-poll" data-poll-state="closed" data-poll-picked="false">
        <p className="text-[14px] font-semibold text-foreground" data-testid="date-poll-closed-no-pick">{COPY.closedNoPick}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">{DRAFT.planUnchanged}</p>
      </section>
    );
  }
  return (
    <section className={CARD} data-testid="plan-share-date-poll" data-poll-state="closed" data-poll-picked="true">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground" data-testid="date-poll-picked-label">{COPY.picked}</p>
      <p className="mt-1 text-[20px] font-bold leading-tight text-foreground" data-testid="date-poll-picked-when">{pollOptionLabel(poll.picked)}</p>
      <p className="mt-2 text-[13px] text-muted-foreground" data-testid="date-poll-picked-by">{COPY.pickedBy(ownerName)}</p>
      {poll.voterCount > 0 ? (
        <p className="mt-0.5 text-[13px] text-muted-foreground" data-testid="date-poll-picked-yes">{COPY.saidYes(poll.picked.yes, poll.voterCount)}</p>
      ) : null}
      {votedYes ? (
        <p className="mt-3 inline-block rounded-full bg-muted px-3 py-1 text-[12px] font-medium text-foreground" data-testid="date-poll-you-voted-yes">{COPY.youVotedYes}</p>
      ) : null}
    </section>
  );
}

function browserStore(): PollKeyStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The live card: loads the poll, restores this browser's own votes, and sends them. Draws nothing with no poll. */
export function PlanShareDatePoll({ token, ownerName, planTitle }: { token: string; ownerName: string | null; planTitle: string }) {
  const [poll, setPoll] = useState<DatePollView | null>(null);
  const [mine, setMine] = useState<GuestPollMine | undefined>(undefined);
  const [key, setKey] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [draft, setDraft] = useState<PollVoteDraft>({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const adopt = (state: GuestPollState) => {
    setPoll(state.poll);
    setMine(state.mine);
    if (state.mine) {
      setName(state.mine.name);
      setEmail(state.mine.email ?? "");
      setMarketing(state.mine.marketingOptIn);
      setDraft(pollVoteDraftFrom(state.mine.votes));
    }
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const loaded = await loadGuestPoll({ token, fetch: (url, init) => fetch(url, init as RequestInit), store: browserStore() });
        if (!live || !loaded) return;
        setKey(loaded.key);
        adopt(loaded.state);
      } catch {
        /* No poll card is better than a broken one; the plan below still renders. */
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!poll) return null;
  const owner = ownerName || DRAFT.ownerFallback;

  if (poll.state === "closed") {
    return <DatePollClosedView poll={poll} ownerName={owner} votedYes={pollVotedYesToPick(poll, mine)} />;
  }

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    const result = await sendGuestVotes({
      token,
      pollId: poll.id,
      key,
      body: pollVoteBody({ name, email, marketing, draft, optionIds: poll.options.map((o) => o.id) }),
      fetch: (url, init) => fetch(url, init as RequestInit),
      store: browserStore(),
    });
    setBusy(false);
    if (result.kind === "error") {
      setError(result.message);
      return;
    }
    if (result.kind === "closed") {
      if (result.state) adopt(result.state);
      return;
    }
    setKey(result.key);
    adopt(result.state);
    setSaved(true);
  };

  return (
    <DatePollVoteView
      poll={poll}
      ownerName={owner}
      planTitle={planTitle}
      name={name}
      email={email}
      marketing={marketing}
      draft={draft}
      hasKey={!!key}
      saved={saved}
      busy={busy}
      error={error}
      onName={setName}
      onEmail={setEmail}
      onMarketing={setMarketing}
      onAnswer={(optionId, answer) => {
        setSaved(false);
        setDraft((prev) => ({ ...prev, [optionId]: answer }));
      }}
      onSubmit={() => void submit()}
    />
  );
}
