import type { AutomationContext, AutomationDefinition } from "../contract";
import { authPasswordResetEmailAutomation } from "./auth-password-reset-email";
import { authVerificationEmailAutomation } from "./auth-verification-email";
import { authWelcomeEmailAutomation } from "./auth-welcome-email";
import { planDeliveredEmailAutomation } from "./plan-delivered-email";
import { itineraryFailedEmailAutomation } from "./itinerary-failed-email";
import { planApprovedEmailAutomation } from "./plan-approved-email";
import { planChangesRequestedEmailAutomation } from "./plan-changes-requested-email";
import { planSuggestionEmailAutomation } from "./plan-suggestion-email";
import { activityEmailAutomation } from "./activity-email";
import { guestInviteSendAutomation } from "./guest-invite-send";
import { emailProviderTransportAutomation } from "./email-provider-transport";

/** Gap A15: retained definition, declared here rather than a second producer file. */
export const authExistingAccountNoticeAutomation: AutomationDefinition<AutomationContext> = {
  id: "messaging.auth-existing-account-notice",
  name: "Queue existing-account signup notice",
  domain: "messaging",
  type: "operational",
  trigger: { kind: "event", events: ["auth.existing_account_notice"] },
  condition: { description: "An existing account is the target of a neutral signup attempt.", evaluate: () => true },
  idempotencyKey: "existing-account-notice:{accountId}:rolling-24h",
  delay: null,
  cancels: [],
  actionGuard: "Database-serialized account/IP limits; live account and recipient verification before transport; cancel account_gone, account_suspended, no_email, recipient_changed or account_daily_limit.",
  action: { kind: "send_message", detail: "Queue in the existing email_outbox; only its dispatcher sends." },
  retryPolicy: "Existing ladder before handoff; stable outbox provider key; uncertain attempts are dead for manual review.",
  failureBehavior: "No direct-send fallback; signup never exposes eligibility or delivery state.",
  enabled: true,
};

export const producerAutomations = [
  authExistingAccountNoticeAutomation,
  authPasswordResetEmailAutomation,
  authVerificationEmailAutomation,
  authWelcomeEmailAutomation,
  planDeliveredEmailAutomation,
  itineraryFailedEmailAutomation,
  planApprovedEmailAutomation,
  planChangesRequestedEmailAutomation,
  planSuggestionEmailAutomation,
  activityEmailAutomation,
  guestInviteSendAutomation,
  emailProviderTransportAutomation,
] as const;

export type MessagingEventDispatcher = <T>(
  id: string,
  event: string,
  payload: unknown,
  context: Record<string, unknown>,
  action: () => Promise<T> | T,
) => Promise<T>;

/** Bind a node's stable ID and declared event to its unchanged producer action. */
export function dispatchMessagingProducer<T>(
  definition: AutomationDefinition<AutomationContext>,
  dispatcher: MessagingEventDispatcher,
  event: string,
  payload: unknown,
  context: Record<string, unknown>,
  action: () => Promise<T> | T,
): Promise<T> {
  return dispatcher(definition.id, event, payload, context, action);
}

/** Downstream adapter for the one configured Resend client's actual transport method. */
export function wrapEmailProviderTransport<TArgs extends unknown[], TResult>(
  originalSend: (...args: TArgs) => Promise<TResult>,
  dispatcher: MessagingEventDispatcher,
): (...args: TArgs) => Promise<TResult> {
  return (...args) => dispatchMessagingProducer(
    emailProviderTransportAutomation,
    dispatcher,
    "email.provider_send",
    null,
    { providerConfigured: true },
    () => originalSend(...args),
  );
}