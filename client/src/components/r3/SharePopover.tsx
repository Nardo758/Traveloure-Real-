/**
 * The owner's Share popover on every R3 board (ledger `2026-12-08-plan-share-rsvp`, Batch 1 item A3).
 *
 * Off: "Turn on link" / "Link is off". On: Copy link, Make a new link (with its consequence line),
 * Turn off link. The state and every write come from the ONE owner rail
 * (`/api/trips/:tripId/share-link`); the token lives only inside the state's `url`.
 *
 * Every string is an UNAPPROVED wording proposal in
 * `deepseek-rebuild-pack/plan-share/WORDING-PROPOSALS.md`.
 */
import { useState, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { apiRequest } from "@/lib/queryClient";
import { DATE_POLL_COPY } from "@/lib/date-poll";

export interface PlanShareLinkState {
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  rsvpClosed: boolean;
  showGoing?: boolean;
  url: string | null;
}

export interface PlanShareOwnerRsvp {
  id: string;
  name: string;
  email: string | null;
  status: "going" | "maybe" | "declined";
  partySize: number;
  dietaryNotes: string | null;
  eventAnswers: Array<{ experienceId: string; status: "going" | "maybe" | "declined" }>;
}

export interface PlanShareOwnerRsvpList {
  replies: PlanShareOwnerRsvp[];
  summary: { going: number; maybe: number; declined: number; goingHeadcount: number; goingAndMaybeHeadcount: number };
  heartCounts: Record<string, number>;
}

const RSVP_LABEL: Record<PlanShareOwnerRsvp["status"], string> = {
  going: "Going",
  maybe: "Maybe",
  declined: "Can't make it",
};

const BOARD_LINE = "var(--r3-board-line)";
const BOARD_INK = "var(--r3-board-ink)";

function absoluteUrl(url: string | null): string {
  if (!url) return "";
  try {
    return new URL(url, window.location.origin).toString();
  } catch {
    return url;
  }
}

export function SharePopover({
  tripId,
  trigger,
  align = "end",
  showDietary = false,
  onStartDatePoll,
}: {
  tripId: string;
  trigger: ReactElement;
  align?: "start" | "center" | "end";
  /** Dietary notes are owner-only and only render on the guest-list boards. */
  showDietary?: boolean;
  /** Opens the owner's date poll sheet. The section is drawn only where a board passes it. */
  onStartDatePoll?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = [`/api/trips/${tripId}/share-link`];
  const { data: state, isLoading } = useQuery<PlanShareLinkState>({
    queryKey,
    queryFn: async () => (await apiRequest("GET", `/api/trips/${tripId}/share-link`)).json() as Promise<PlanShareLinkState>,
    enabled: open && !!tripId,
    retry: false,
  });

  const rsvpKey = [`/api/trips/${tripId}/share-rsvps`];
  const { data: rsvpList } = useQuery<PlanShareOwnerRsvpList>({
    queryKey: rsvpKey,
    queryFn: async () => (await apiRequest("GET", `/api/trips/${tripId}/share-rsvps`)).json() as Promise<PlanShareOwnerRsvpList>,
    enabled: open && !!tripId && state?.active === true,
    retry: false,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: rsvpKey });
  };

  const enable = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/trips/${tripId}/share-link`)).json() as Promise<PlanShareLinkState>,
    onSuccess: () => void refresh(),
  });
  const reset = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/trips/${tripId}/share-link/reset`)).json() as Promise<PlanShareLinkState>,
    onSuccess: () => void refresh(),
  });
  const disable = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", `/api/trips/${tripId}/share-link`)).json(),
    onSuccess: () => void refresh(),
  });
  const toggleClosed = useMutation({
    mutationFn: async (closed: boolean) =>
      (await apiRequest("PATCH", `/api/trips/${tripId}/share-link`, { rsvpClosed: closed })).json(),
    onSuccess: () => void refresh(),
  });
  const toggleShowGoing = useMutation({
    mutationFn: async (on: boolean) =>
      (await apiRequest("PATCH", `/api/trips/${tripId}/share-link`, { showGoing: on })).json(),
    onSuccess: () => void refresh(),
  });
  const deleteReply = useMutation({
    mutationFn: async (rsvpId: string) =>
      (await apiRequest("DELETE", `/api/trips/${tripId}/share-rsvps/${encodeURIComponent(rsvpId)}`)).json(),
    onSuccess: () => void refresh(),
  });
  const deleteAll = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", `/api/trips/${tripId}/share-rsvps`)).json(),
    onSuccess: () => void refresh(),
  });

  const busy =
    enable.isPending ||
    reset.isPending ||
    disable.isPending ||
    toggleClosed.isPending ||
    deleteReply.isPending ||
    deleteAll.isPending;
  const active = state?.active === true;
  const url = absoluteUrl(state?.url ?? null);

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* The clipboard can be unavailable; the link stays visible in the field. */
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align={align} className="w-[320px] p-4" data-testid="share-popover">
        <p className="text-[15px] font-semibold text-foreground">Share this plan</p>
        <p className="mt-1 text-[12px] leading-snug text-muted-foreground">
          {"Anyone with the link can see this plan. They can't see prices or your contact details."}
        </p>

        {isLoading ? <div className="mt-4 h-9 animate-pulse rounded bg-muted" aria-busy="true" /> : null}

        {onStartDatePoll ? (
          <div className="mt-4 rounded-lg border p-3" style={{ borderColor: BOARD_LINE }} data-testid="share-date-poll">
            <p className="text-[13px] font-semibold text-foreground">{DATE_POLL_COPY.entryLabel}</p>
            <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{DATE_POLL_COPY.entryNote}</p>
            <button
              type="button"
              className="mt-2 h-10 w-full rounded-lg border px-3 text-[13px] font-semibold"
              style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
              onClick={() => {
                setOpen(false);
                onStartDatePoll();
              }}
              data-testid="share-start-date-poll"
            >
              {DATE_POLL_COPY.start}
            </button>
          </div>
        ) : null}

        {!isLoading && !active ? (
          <div className="mt-4" data-testid="share-off">
            <p className="text-[13px] text-muted-foreground">Link is off</p>
            <button
              type="button"
              className="mt-2 h-10 w-full rounded-lg px-3 text-[13px] font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: BOARD_INK }}
              onClick={() => enable.mutate()}
              disabled={busy}
              data-testid="share-enable"
            >
              Turn on link
            </button>
          </div>
        ) : null}

        {!isLoading && active ? (
          <div className="mt-4 space-y-2" data-testid="share-on">
            <input
              readOnly
              value={url}
              aria-label="Share this plan"
              className="h-9 w-full rounded-lg border bg-background px-3 text-[12px] text-foreground"
              style={{ borderColor: BOARD_LINE }}
              data-testid="share-url"
            />
            <button
              type="button"
              className="h-10 w-full rounded-lg border px-3 text-[13px] font-semibold"
              style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
              onClick={() => void copy()}
              data-testid="share-copy"
            >
              {copied ? "Link copied" : "Copy link"}
            </button>
            <div className="pt-1">
              <button
                type="button"
                className="h-9 w-full rounded-lg border px-3 text-[13px] font-medium disabled:opacity-50"
                style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
                onClick={() => reset.mutate()}
                disabled={busy}
                data-testid="share-reset"
              >
                Make a new link
              </button>
              <p className="mt-1 text-[12px] text-muted-foreground">The old link stops working.</p>
            </div>
            <button
              type="button"
              className="h-9 w-full rounded-lg px-3 text-[13px] font-medium text-muted-foreground disabled:opacity-50"
              onClick={() => disable.mutate()}
              disabled={busy}
              data-testid="share-disable"
            >
              Turn off link
            </button>

            <div className="border-t pt-2" style={{ borderColor: BOARD_LINE }} data-testid="share-replies">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] text-foreground" data-testid="share-rsvp-counts">
                  {(rsvpList?.summary.going ?? 0)} going{", "}{(rsvpList?.summary.maybe ?? 0)} maybe
                </p>
                <label className="flex items-center gap-1 text-[12px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={state?.rsvpClosed === true}
                    onChange={(event) => toggleClosed.mutate(event.target.checked)}
                    disabled={busy}
                    data-testid="share-close-replies"
                  />
                  Close replies
                </label>
              </div>
              {/* Idea 17: off unless the owner turns it on. Guests then see first names of those going, nothing else. */}
              <label className="mt-2 flex min-h-11 items-center gap-2 text-[12px] text-foreground">
                <input
                  type="checkbox"
                  checked={state?.showGoing === true}
                  onChange={(event) => toggleShowGoing.mutate(event.target.checked)}
                  disabled={busy}
                  data-testid="share-show-going"
                />
                {"Show who's coming to guests"}
              </label>

              {(rsvpList?.replies ?? []).length > 0 ? (
                <ul className="mt-2 max-h-56 divide-y overflow-y-auto" data-testid="share-reply-list">
                  {(rsvpList?.replies ?? []).map((reply) => (
                    <li key={reply.id} className="py-2" data-testid="share-reply">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-foreground">{reply.name}</p>
                          <p className="text-[12px] text-muted-foreground">
                            {RSVP_LABEL[reply.status]}
                            {" \u00b7 "}x{reply.partySize}
                          </p>
                          {showDietary && reply.dietaryNotes ? (
                            <p className="text-[12px] text-muted-foreground">{reply.dietaryNotes}</p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          className="shrink-0 text-[12px] font-medium text-muted-foreground underline underline-offset-2 disabled:opacity-50"
                          onClick={() => deleteReply.mutate(reply.id)}
                          disabled={busy}
                          data-testid="share-delete-reply"
                        >
                          Delete reply
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {(rsvpList?.replies ?? []).length > 0 ? (
                <button
                  type="button"
                  className="mt-2 h-9 w-full rounded-lg px-3 text-[12px] font-medium text-muted-foreground disabled:opacity-50"
                  onClick={() => {
                    if (window.confirm("Delete all replies")) deleteAll.mutate();
                  }}
                  disabled={busy}
                  data-testid="share-delete-all"
                >
                  Delete all replies
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
