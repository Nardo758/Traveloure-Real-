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

export interface PlanShareLinkState {
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  rsvpClosed: boolean;
  url: string | null;
}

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
}: {
  tripId: string;
  trigger: ReactElement;
  align?: "start" | "center" | "end";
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

  const refresh = () => queryClient.invalidateQueries({ queryKey });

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

  const busy = enable.isPending || reset.isPending || disable.isPending;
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
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
