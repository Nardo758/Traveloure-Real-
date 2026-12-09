import { Button } from "@/components/ui/button";
import type { AiDraftFailureNotice } from "@/lib/slip-free-draft";

/** The traveler-facing error for a real model failure. Retry is the only action. */
export function AiDraftFailureAlert({ notice, onRetry }: { notice: AiDraftFailureNotice; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      data-testid="ai-draft-failure"
      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground"
    >
      <p className="font-medium" data-testid="ai-draft-failure-title">
        {notice.title}
      </p>
      <p data-testid="ai-draft-failure-message">{notice.description}</p>
      {onRetry ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={onRetry}
          data-testid="ai-draft-retry"
        >
          Try again
        </Button>
      ) : null}
    </div>
  );
}
