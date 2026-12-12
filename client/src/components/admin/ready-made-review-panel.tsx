/**
 * Admin review of one ready-made (board-ready-made-builder round 2: "Admin approval: checklist, score, reviewer
 * notes"; R83, R84 and the Send back row).
 *
 * The checklist and the score are the server's own evaluation, the same one the author sees and the same gate
 * Approve runs. Approve is off while any block remains; the server refuses it too. Reviewer notes are our team's own.
 * "Send back" carries the message to the expert. An edit to a live listing is flagged, and sending it back leaves the
 * approved version on sale.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { CheckCircle2, Undo2 } from "lucide-react";
import { PHOTO_RIGHTS_CONFIRMED_LABEL } from "@/lib/cms-console-copy";
import { BuildStandardMeter } from "@/components/expert/build-standard-meter";
import type { BuildStandardResult } from "@shared/ready-made-build-standard";
import { pausedBecauseLine, RECHECK_COPY, REVIEW_LEVEL_COPY, reviewProgressLine, type ReviewLevelResult } from "@shared/ready-made-review-level";
import { admitMinQualityScore, LIVE_EDIT_COPY, notReadyLine, REVIEW_COPY, REVIEW_MESSAGE_MAX_CHARS, REVIEW_NOTES_MAX_CHARS } from "@shared/ready-made-live-edit";

export interface ReadyMadeReview {
  id: string;
  isLiveEdit: boolean;
  changes: string[];
  missing: Array<{ requirement: string; message: string }>;
  standard: BuildStandardResult;
  reviewNotes: string;
  isAfterCheck?: boolean;
  reviewLevel?: ReviewLevelResult;
  pausedAt?: string | null;
  pausedReason?: string | null;
}

export const reviewQueryKey = (id: string) => [`/api/admin/ready-made/${id}/review`] as const;
export const MIN_SCORE_QUERY_KEY = ["/api/admin/ready-made/min-quality-score"] as const;

async function send(method: string, url: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(json?.message ?? `Failed (${res.status})`));
  return json;
}

export function ReadyMadeReviewPanel({ id, onDone }: { id: string; onDone: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<ReadyMadeReview>({ queryKey: reviewQueryKey(id) });
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState("");
  const [ticked, setTicked] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => { if (data) setNotes(data.reviewNotes ?? ""); }, [data?.reviewNotes]);

  const saveNotes = useMutation({
    mutationFn: () => send("PUT", `/api/admin/ready-made/${id}/review-notes`, { reviewNotes: notes }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: reviewQueryKey(id) }); toast({ title: "Notes saved" }); },
    onError: (e: Error) => toast({ title: "Notes not saved", description: e.message, variant: "destructive" }),
  });
  const base = data?.isLiveEdit ? `/api/admin/ready-made/${id}/edit` : `/api/admin/ready-made/${id}`;
  const approve = useMutation({
    mutationFn: () => send("POST", `${base}/approve`, { photoRightsTicked: ticked }),
    onSuccess: () => { setRefusal(null); toast({ title: data?.isLiveEdit ? "Edit approved" : "Store listing approved" }); onDone(); },
    onError: (e: Error) => { setRefusal(e.message); qc.invalidateQueries({ queryKey: reviewQueryKey(id) }); },
  });
  const sendBack = useMutation({
    mutationFn: () => send("POST", data?.isLiveEdit ? `${base}/send-back` : `${base}/reject`, { reason: message }),
    onSuccess: () => { toast({ title: "Sent back to the expert" }); onDone(); },
    onError: (e: Error) => toast({ title: "Not sent", description: e.message, variant: "destructive" }),
  });

  const checked = useMutation({
    mutationFn: () => send("POST", `/api/admin/ready-made/${id}/edit/checked`, {}),
    onSuccess: () => { toast({ title: "Marked checked" }); onDone(); },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const pause = useMutation({
    mutationFn: () => send("POST", `/api/admin/ready-made/${id}/${data?.pausedAt ? "unpause" : "pause"}`, {}),
    onSuccess: () => { toast({ title: data?.pausedAt ? "Back on sale" : "Listing paused" }); qc.invalidateQueries({ queryKey: reviewQueryKey(id) }); onDone(); },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });

  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (isError || !data) return <p className="text-sm text-destructive" data-testid={`rm-review-failed-${id}`}>The review could not be loaded.</p>;

  const blocked = data.missing.length > 0;
  return (
    <div className="space-y-3" data-testid={`rm-review-${id}`}>
      {data.isLiveEdit && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid={`rm-edit-flag-${id}`}>
          <div className="font-semibold">{LIVE_EDIT_COPY.editFlag}</div>
          <div>{LIVE_EDIT_COPY.editFlagLine}</div>
          {data.changes.length > 0 && (
            <div className="mt-1" data-testid={`rm-edit-changes-${id}`}>{LIVE_EDIT_COPY.changedHeading}: {data.changes.join(", ")}</div>
          )}
        </div>
      )}

      {data.reviewLevel && (
        <div className="rounded-md border p-3 text-sm" data-testid={`rm-review-level-${id}`}>
          <span className="font-semibold">{REVIEW_LEVEL_COPY.heading}: {data.reviewLevel.level === "light" ? REVIEW_LEVEL_COPY.light : REVIEW_LEVEL_COPY.full}</span>
          <div className="text-xs text-muted-foreground">{reviewProgressLine(data.reviewLevel)}</div>
        </div>
      )}
      {data.isAfterCheck && (
        <div className="rounded-md border border-teal-300 bg-teal-50 p-3 text-sm text-teal-900" data-testid={`rm-after-check-${id}`}>
          <div className="font-semibold">{REVIEW_LEVEL_COPY.afterCheckFlag}</div>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => checked.mutate()} disabled={checked.isPending} data-testid={`button-rm-checked-${id}`}>
            {REVIEW_LEVEL_COPY.afterCheckDone}
          </Button>
        </div>
      )}
      {data.pausedAt && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900" data-testid={`rm-paused-${id}`}>
          <span className="font-semibold">{RECHECK_COPY.paused}.</span> {data.pausedReason === "reviewer" ? RECHECK_COPY.pausedByReviewer : pausedBecauseLine(data.pausedAt, data.missing.length)}
        </div>
      )}

      <BuildStandardMeter standard={data.standard} onJump={() => {}} />

      <div className="rounded-md border p-3" data-testid={`rm-checklist-${id}`}>
        <div className="text-xs font-semibold text-muted-foreground">{REVIEW_COPY.checklistHeading}</div>
        {blocked ? (
          <>
            <ul className="mt-1 list-disc pl-5 text-sm text-destructive">
              {data.missing.map((m, i) => <li key={i} data-testid={`rm-missing-${id}-${i}`}>{m.message}</li>)}
            </ul>
            <p className="mt-2 text-sm font-medium text-destructive" data-testid={`rm-not-ready-${id}`}>{notReadyLine(data.missing.length)}</p>
          </>
        ) : (
          <p className="mt-1 text-sm" data-testid={`rm-ready-${id}`}>Nothing blocks approval.</p>
        )}
      </div>

      <div>
        <label className="text-sm font-medium" htmlFor={`rm-notes-${id}`}>{REVIEW_COPY.notesLabel}</label>
        <p className="text-xs text-muted-foreground">{REVIEW_COPY.notesHint}</p>
        <Textarea id={`rm-notes-${id}`} className="mt-1 border" value={notes} maxLength={REVIEW_NOTES_MAX_CHARS} onChange={(e) => setNotes(e.target.value)} data-testid={`rm-review-notes-${id}`} />
        <Button variant="outline" size="sm" className="mt-2" onClick={() => saveNotes.mutate()} disabled={saveNotes.isPending || notes === (data.reviewNotes ?? "")} data-testid={`button-rm-save-notes-${id}`}>
          Save notes
        </Button>
      </div>

      <div>
        <label className="text-sm font-medium" htmlFor={`rm-message-${id}`}>{REVIEW_COPY.messageLabel}</label>
        <Textarea id={`rm-message-${id}`} className="mt-1 border" value={message} maxLength={REVIEW_MESSAGE_MAX_CHARS} onChange={(e) => setMessage(e.target.value)} data-testid={`rm-reject-reason-${id}`} />
      </div>

      <label className="flex items-center gap-2 text-sm" htmlFor={`rm-photo-rights-${id}`}>
        <input id={`rm-photo-rights-${id}`} type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} data-testid={`checkbox-rm-photo-rights-${id}`} />
        {PHOTO_RIGHTS_CONFIRMED_LABEL}
      </label>
      {refusal ? <p className="text-sm text-destructive" data-testid={`rm-refusal-${id}`}>{refusal}</p> : null}

      <div className="flex flex-wrap gap-2">
        {!data.isAfterCheck && <Button onClick={() => approve.mutate()} disabled={blocked || approve.isPending} data-testid={`button-rm-approve-${id}`}>
          <CheckCircle2 className="mr-2 h-4 w-4" /> {data.isLiveEdit ? REVIEW_COPY.approveEdit : REVIEW_COPY.approve}
        </Button>}
        {!data.isAfterCheck && (
          <Button variant="destructive" onClick={() => sendBack.mutate()} disabled={sendBack.isPending || !message.trim()} data-testid={`button-rm-reject-${id}`}>
            <Undo2 className="mr-2 h-4 w-4" /> {REVIEW_COPY.sendBack}
          </Button>
        )}
        {data.isLiveEdit && (!data.pausedAt || data.pausedReason === "reviewer") && (
          <Button variant="outline" onClick={() => pause.mutate()} disabled={pause.isPending} data-testid={`button-rm-pause-${id}`}>
            {data.pausedAt ? RECHECK_COPY.adminUnpause : RECHECK_COPY.adminPause}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The minimum quality score a ready-made needs to be submitted. One whole number from 0 to 100, for every listing. */
export function ReadyMadeMinScoreSetting() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data } = useQuery<{ minimumScore: number }>({ queryKey: MIN_SCORE_QUERY_KEY });
  const [value, setValue] = useState("");
  useEffect(() => { if (data) setValue(String(data.minimumScore)); }, [data?.minimumScore]);
  const admitted = admitMinQualityScore(value);
  const save = useMutation({
    mutationFn: () => send("PUT", "/api/admin/ready-made/min-quality-score", { minimumScore: admitted }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: MIN_SCORE_QUERY_KEY });
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").endsWith("/review") });
      toast({ title: "Minimum saved" });
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="rounded-md border p-3" data-testid="rm-min-score">
      <label className="text-sm font-medium" htmlFor="rm-min-score-input">{REVIEW_COPY.minScoreLabel}</label>
      <p className="text-xs text-muted-foreground">{REVIEW_COPY.minScoreHint}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input id="rm-min-score-input" className="w-24 border" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} data-testid="input-rm-min-score" />
        <Button variant="outline" onClick={() => save.mutate()} disabled={admitted === null || save.isPending || admitted === data?.minimumScore} data-testid="button-rm-min-score-save">
          {REVIEW_COPY.minScoreSave}
        </Button>
      </div>
      {value !== "" && admitted === null ? <p className="mt-1 text-sm text-destructive" data-testid="text-rm-min-score-refusal">{REVIEW_COPY.minScoreRefusal}</p> : null}
    </div>
  );
}
