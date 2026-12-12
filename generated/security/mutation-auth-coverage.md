# Mutation authorization coverage report

Generated deterministically from `generated/security/mutation-auth-manifest.json` by `scripts/generate-mutation-auth-coverage.ts`.

## Coverage summary

- **Tested: 231/820**; remaining: **589**.
- Admin: **181/238**; payments: **17/31**; user-data: **33/281**; other: **0/270**.

## Methodology and live evidence

- Every unique `METHOD effectivePath` in the manifest receives exactly one tested/untested disposition; duplicate registrations are normalized to one reachable endpoint.
- Evidence state: **fresh**; manifest SHA-256: `e41f6c8c8294cef0b15eb109841c11206c34af39dc17aaab92c7a934e91bcaf3`; run timestamp: 2026-12-12T16:56:19.170Z.
- `admin`: **passed**, 181 exact endpoint keys, context `admin`.
- `highrisk-unauthenticated`: **failed**, 0 exact endpoint keys, context `unauthenticated`.
- `expert-provider-wrong-role`: **failed**, 0 exact endpoint keys, context `wrong-role`.
- `resource-ownership`: **passed**, 37 exact endpoint keys, context `resource-owner`.
- `payments-resource-ownership`: **passed**, 5 exact endpoint keys, context `payments-resource-owner`.
- `payments-other-rails-ownership`: **passed**, 10 exact endpoint keys, context `payments-other-rails-owner`.
- `optimization-confirm`: **passed**, 1 exact endpoint keys, context `optimization-confirm`.
- An endpoint is tested only when a passing, non-skipped suite in the fresh evidence artifact names that exact endpoint in its required context. Route classification alone never promotes coverage.
- Totals are a strict endpoint union, not a sum of evidence dimensions. Endpoints with both unauthenticated and cross-owner evidence are counted once.
- The confirmed optimization-confirm ownership bug is fixed: missing or mismatched Stripe `metadata.userId` is rejected before DB/revenue writes.
- Payments/user-data signature endpoints (2) are counted only for unsigned-request coverage. Session-self payments/user-data endpoints are counted from fresh unauthenticated evidence, except the 29 explicit handler-fixture exclusions below; only those exclusions are **not tested**.

## Remaining risk

Untested endpoints below need endpoint-appropriate coverage. In particular, excluded expert/provider workflows require real handler-owned resources; public/system routes and all other-category routes have no authorization assertion in this strict report.

## Untested endpoints

| Endpoint | Risk | Boundary | Source | Exact reason |
| --- | --- | --- | --- | --- |
| DELETE /api/admin/ai-keys/:provider | admin | admin-role | server/routes/admin-ai-keys.routes.ts:119 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/waitlist/:id | admin | admin-role | server/routes/launch-waitlist.routes.ts:257 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/anchors/:id | other | resource-owner | server/routes/trips.routes.ts:1879 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/auth/account | user-data | session-self | server/replit_integrations/auth/routes.ts:230 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/blog/posts/:slug/reactions/:kind | other | session-self | server/routes/blog.routes.ts:237 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/cart | user-data | session-self | server/routes.ts:10303 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/cart/:id | user-data | session-self | server/routes.ts:10285 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/contracts/:id | user-data | session-self | server/routes.ts:13460 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/conversations/:id | user-data | session-self | server/replit_integrations/chat/routes.ts:108 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/coordination-bookings/:id | other | session-self | server/routes.ts:11686 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/coordination-states/:id | other | session-self | server/routes.ts:11584 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/custom-venues/:id | other | resource-owner | server/routes/content.routes.ts:1275 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/destination-calendar/events/:id | other | session-self | server/routes/content.routes.ts:2502 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/emergency-contacts/:id | other | session-self | server/routes/content.routes.ts:7567 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/expert-workspace/collections/:id/items/:itemId | other | public-or-system | server/routes/expert-workspace.routes.ts:793 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| DELETE /api/expert/content-items/:id | user-data | session-self | server/routes/expert-console.routes.ts:857 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/knowledge-nuggets/:id | user-data | session-self | server/routes/expert-console.routes.ts:728 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/ready-made/build/:id | user-data | resource-owner | server/routes/ready-made.routes.ts:346 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| DELETE /api/expert/selected-services/:serviceOfferingId | user-data | session-self | server/routes.ts:6225 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/service-listings/:id | user-data | session-self | server/routes.ts:6414 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/specializations/:specialization | user-data | session-self | server/routes.ts:6263 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/vendors/:vendorId | user-data | session-self | server/routes/experts.routes.ts:447 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/faqs/:id | other | session-self | server/routes/content.routes.ts:2307 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/guest-plans/current/items/:id | other | public-or-system | server/routes/guest-plans.routes.ts:233 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| DELETE /api/interests/:contentType/:contentId | other | session-self | server/routes/content-interests.routes.ts:45 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/invites/:inviteId | other | session-self | server/routes/guest-invites.ts:408 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/me/ea-links/:id | user-data | session-self | server/routes/ea.routes.ts:816 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/me/payment-methods/:id | payments | session-self | server/routes/payment-methods.routes.ts:85 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/me/profile-photo | user-data | session-self | server/routes/profile-photo.routes.ts:114 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/me/slots/:slotId | user-data | resource-owner | server/routes/expert-console.routes.ts:308 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| DELETE /api/me/waitlist-markets/:market | user-data | session-self | server/routes/launch-waitlist.routes.ts:191 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/messages/block/:targetUserId | user-data | session-self | server/routes/messages.ts:334 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/notifications/:id | user-data | resource-owner | server/routes/content.routes.ts:3487 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| DELETE /api/occasions/:id | other | session-self | server/routes/occasions.routes.ts:163 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/participants/:id | user-data | session-self | server/routes/content.routes.ts:7468 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/plan-share/rsvps/mine | other | public-or-system | server/routes/plan-share.routes.ts:214 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| DELETE /api/plans/:id/feedback | other | session-self | server/routes/feedback.routes.ts:74 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/provider/availability/:id | user-data | session-self | server/routes.ts:11363 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/blackout-dates/:id | user-data | resource-owner | server/routes/experts.routes.ts:511 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| DELETE /api/provider/bundles/:id | user-data | session-self | server/routes/provider.routes.ts:448 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/properties/:id | user-data | session-self | server/routes/provider.routes.ts:797 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/rooms/:id | user-data | session-self | server/routes/provider.routes.ts:932 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/services/:id | user-data | session-self | server/routes.ts:5289 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/push/subscriptions | other | session-self | server/routes/push.routes.ts:106 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/saved-items/:id | user-data | session-self | server/routes/saved-items.routes.ts:134 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/saved-items/shares/:shareId | user-data | session-self | server/routes/saved-items.routes.ts:108 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/transactions/:id | other | session-self | server/routes/content.routes.ts:7529 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/trips/:tripId/checklist/:itemId | user-data | session-self | server/routes/trips.routes.ts:1096 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/date-poll/options/:optionId | user-data | session-self | server/routes/plan-date-poll.routes.ts:128 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/option-sets/:setId/options/:optionId | user-data | session-self | server/routes/plan-option-sets.routes.ts:213 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/phone-delivery/calendar | user-data | session-self | server/routes/phone-delivery.routes.ts:59 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/share-link | user-data | session-self | server/routes/plan-share.routes.ts:137 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/share-rsvps | user-data | session-self | server/routes/plan-share.routes.ts:251 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/share-rsvps/:rsvpId | user-data | session-self | server/routes/plan-share.routes.ts:239 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/upsell/expert-review/endorse | other | session-self | server/routes/upsell.routes.ts:746 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/user-experience-items/:id | other | resource-owner | server/routes/content.routes.ts:2243 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/user-experiences/:id | other | session-self | server/routes/content.routes.ts:2157 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/admin/blog/posts/:id | admin | admin-role | server/routes/blog.routes.ts:169 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/bot-accounts/:id/scopes | admin | admin-role | server/routes/bot-admin.routes.ts:92 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/concierge-task-kinds/:id | admin | admin-role | server/routes/concierge-task-kinds.routes.ts:68 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/content-sources/:id | admin | admin-role | server/routes/content-sources.routes.ts:88 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/evidence-thresholds/:key | admin | admin-role | server/routes/neighborhood-claims.routes.ts:311 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/experience-themes/:id | admin | admin-role | server/routes/experience-themes.routes.ts:69 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/ticker/:id | admin | admin-role | server/routes/ticker.routes.ts:162 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/affiliate-booking-requests/:id | other | resource-owner | server/routes/content.routes.ts:8246 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/cart/:id | user-data | session-self | server/routes.ts:10213 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/contracts/:id | user-data | session-self | server/routes.ts:13391 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/conversations/:id | user-data | session-self | server/replit_integrations/chat/routes.ts:90 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/coordination-bookings/:id | other | session-self | server/routes.ts:11644 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/coordination-states/:id | other | session-self | server/routes.ts:11479 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/coordination-states/:id/status | other | session-self | server/routes.ts:11507 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/custom-venues/:id | other | resource-owner | server/routes/content.routes.ts:1239 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/emergency-contacts/:id | other | session-self | server/routes/content.routes.ts:7549 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-requests/:id/complete | other | session-self | server/routes/booking-actions.ts:451 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-review/:shareToken/acknowledge | other | resource-owner | server/routes/trips.routes.ts:3030 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-workspace/edits/:editId/submit | other | session-self | server/routes/expert-workspace.routes.ts:863 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-workspace/gaps/:id/assign | other | session-self | server/routes/expert-workspace.routes.ts:917 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-workspace/gaps/:id/resolve | other | public-or-system | server/routes/expert-workspace.routes.ts:934 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PATCH /api/expert-workspace/library/:id/extracted-places/:index | other | resource-owner | server/routes/expert-workspace.routes.ts:426 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert/assignments/:assignmentId/workspace-status | user-data | resource-owner | server/routes/booking-actions.ts:1406 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/expert/bookings/:id/status | user-data | session-self | server/routes.ts:8209 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/expert/content-items/:id | user-data | session-self | server/routes/expert-console.routes.ts:799 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/content-items/:id/status | user-data | session-self | server/routes/expert-console.routes.ts:836 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/knowledge-nuggets/:id | user-data | session-self | server/routes/expert-console.routes.ts:680 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/local-events/:id | user-data | session-self | server/routes/expert-local-events.routes.ts:91 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/neighborhoods | user-data | session-self | server/routes.ts:5988 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/photo | user-data | session-self | server/routes.ts:6188 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/profile | user-data | session-self | server/routes.ts:6092 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/profile-notes | user-data | session-self | server/routes.ts:6035 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/ready-made/:id | user-data | session-self | server/routes/ready-made.routes.ts:890 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| PATCH /api/expert/ready-made/build/:tripId | user-data | resource-owner | server/routes/ready-made.routes.ts:310 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| PATCH /api/expert/role | user-data | session-self | server/routes/expert-console.routes.ts:94 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/expert/service-listings/:id | user-data | session-self | server/routes.ts:6338 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/services/:id/status | user-data | resource-owner | server/routes.ts:6873 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/faqs/:id | other | session-self | server/routes/content.routes.ts:2285 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/guest-plans/current | other | public-or-system | server/routes/guest-plans.routes.ts:178 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PATCH /api/guest-plans/current/items/:id | other | public-or-system | server/routes/guest-plans.routes.ts:244 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PATCH /api/itinerary-share/:token/acknowledge | other | resource-owner | server/routes/trips.routes.ts:2873 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/me/handle | user-data | resource-owner | server/routes/storefront.routes.ts:104 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/me/home-city | user-data | session-self | server/routes/occasions.routes.ts:190 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/itinerary-email-preferences | user-data | session-self | server/routes/itinerary-email-preferences.routes.ts:48 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/notification-email | user-data | session-self | server/routes/storefront.routes.ts:1760 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/preferences | user-data | session-self | server/routes/storefront.routes.ts:283 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/reviews/:id/reply | user-data | resource-owner | server/routes/review-replies.routes.ts:116 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/me/storefront | user-data | session-self | server/routes/storefront.routes.ts:357 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/travel-preferences | user-data | session-self | server/routes/storefront.routes.ts:447 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/traveler-profile | user-data | session-self | server/routes/traveler-profile.routes.ts:68 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/vacation | user-data | session-self | server/routes/vacation.routes.ts:74 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/weekend-digest | user-data | session-self | server/routes/weekend-digest.routes.ts:42 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/messages/:messageId/read | user-data | session-self | server/routes/messages.ts:254 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/messages/conversation/:conversationId/read-all | user-data | session-self | server/routes/messages.ts:270 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/notifications/:id/read | user-data | resource-owner | server/routes/content.routes.ts:3465 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/occasions/:id | other | session-self | server/routes/occasions.routes.ts:123 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/participants/:id | user-data | resource-owner | server/routes/content.routes.ts:7404 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/participants/:id/rsvp | user-data | session-self | server/routes/content.routes.ts:7430 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/profile | user-data | session-self | server/replit_integrations/auth/routes.ts:114 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/provider-application | other | session-self | server/routes.ts:3155 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/provider/availability/:id | user-data | session-self | server/routes.ts:11339 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/bookings/:id/status | user-data | session-self | server/routes.ts:8213 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/bundles/:id | user-data | session-self | server/routes/provider.routes.ts:348 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/properties/:id | user-data | session-self | server/routes/provider.routes.ts:732 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/rooms/:id | user-data | session-self | server/routes/provider.routes.ts:885 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/services/:id | user-data | resource-owner | server/routes.ts:4705 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/provider/settings | user-data | resource-owner | server/routes/provider.routes.ts:128 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/service-bookings/:id/document-checklist | other | session-self | server/routes.ts:8671 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/service-bookings/:id/visa-status | other | session-self | server/routes.ts:8606 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/short-links/:id | other | resource-owner | server/routes/short-links.routes.ts:192 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/transactions/:id | other | session-self | server/routes/content.routes.ts:7511 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/transport-legs/:legId/mode | other | resource-owner | server/routes/trips.routes.ts:2410 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/transport-legs/:legId/status | other | resource-owner | server/routes/plancard.routes.ts:1138 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/trips/:id/suggestions/:suggestionId | user-data | resource-owner | server/routes/booking-actions.ts:1200 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/trips/:tripId/checklist/:itemId | user-data | session-self | server/routes/trips.routes.ts:1063 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/trips/:tripId/expert-notes | user-data | session-self | server/routes/booking-actions.ts:1906 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/trips/:tripId/occasion | user-data | session-self | server/routes/trips.routes.ts:3782 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/trips/:tripId/share-link | user-data | session-self | server/routes/plan-share.routes.ts:150 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/user-experience-items/:id | other | resource-owner | server/routes/content.routes.ts:2220 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/user-experiences/:id | other | resource-owner | server/routes/content.routes.ts:2108 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/admin/ai-keys/:provider/test | admin | admin-role | server/routes/admin-ai-keys.routes.ts:104 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/drafts | admin | admin-role | server/routes/blog.routes.ts:124 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/event-guides | admin | admin-role | server/routes/blog.routes.ts:141 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts | admin | admin-role | server/routes/blog.routes.ts:109 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts/:id/publish | admin | admin-role | server/routes/blog.routes.ts:179 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts/:id/submit | admin | admin-role | server/routes/blog.routes.ts:175 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts/:id/withdraw | admin | admin-role | server/routes/blog.routes.ts:187 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/race-weekends | admin | admin-role | server/routes/blog.routes.ts:163 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/series-follows | admin | admin-role | server/routes/blog.routes.ts:151 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/travelpulse-weekly | admin | admin-role | server/routes/blog.routes.ts:133 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-accounts | admin | admin-role | server/routes/bot-admin.routes.ts:62 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-accounts/:id/revoke | admin | admin-role | server/routes/bot-admin.routes.ts:77 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/:id/approve | admin | admin-role | server/routes/bot-admin.routes.ts:132 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/:id/assign | admin | admin-role | server/routes/bot-admin.routes.ts:171 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/:id/reject | admin | admin-role | server/routes/bot-admin.routes.ts:152 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/refresh-facts/:id/approve | admin | admin-role | server/routes/bot-admin.routes.ts:217 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/city-knowledge/:cityKey/sign-off | admin | admin-role | server/routes/city-knowledge.routes.ts:98 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/concierge-task-kinds | admin | admin-role | server/routes/concierge-task-kinds.routes.ts:57 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources | admin | admin-role | server/routes/content-sources.routes.ts:78 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/activate | admin | admin-role | server/routes/content-sources.routes.ts:96 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/deactivate | admin | admin-role | server/routes/content-sources.routes.ts:104 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/public-ok | admin | admin-role | server/routes/content-sources.routes.ts:112 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/signoff | admin | admin-role | server/routes/content-sources.routes.ts:120 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experience-theme-suggestions/:id/accept | admin | admin-role | server/routes/experience-themes.routes.ts:79 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experience-theme-suggestions/:id/dismiss | admin | admin-role | server/routes/experience-themes.routes.ts:87 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experience-themes | admin | admin-role | server/routes/experience-themes.routes.ts:56 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/expert-applications/:id/city-knowledge/retake | admin | admin-role | server/routes/city-knowledge.routes.ts:134 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/handoffs/:id/assign | admin | admin-role | server/routes/handoff.routes.ts:469 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/market-builder | admin | admin-role | server/routes/admin-market-builder.routes.ts:48 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/market-builder/:id/cancel | admin | admin-role | server/routes/admin-market-builder.routes.ts:50 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/market-builder/:id/gates/:gate | admin | admin-role | server/routes/admin-market-builder.routes.ts:65 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/market-builder/:id/raise-budget | admin | admin-role | server/routes/admin-market-builder.routes.ts:52 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/market-builder/:id/resume | admin | admin-role | server/routes/admin-market-builder.routes.ts:51 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/:id/ratify | admin | admin-role | server/routes/neighborhood-claims.routes.ts:237 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/:id/rescore | admin | admin-role | server/routes/neighborhood-claims.routes.ts:288 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/:id/return | admin | admin-role | server/routes/neighborhood-claims.routes.ts:263 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/manual-entry | admin | admin-role | server/routes/neighborhood-claims.routes.ts:161 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/place-photo-blocks | admin | admin-role | server/routes/place-photo-blocks.routes.ts:25 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/staff/:userId/markets | admin | admin-role | server/routes/staff-admin.routes.ts:102 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/staff/:userId/role | admin | admin-role | server/routes/staff-admin.routes.ts:75 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/ticker | admin | admin-role | server/routes/ticker.routes.ts:131 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/waitlist/market-opened | admin | admin-role | server/routes/launch-waitlist.routes.ts:278 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/affiliate-booking-requests | other | resource-owner | server/routes/content.routes.ts:7809 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate-booking-requests/:id/claim | other | session-self | server/routes/content.routes.ts:8188 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate-booking-requests/:id/verify | other | session-self | server/routes/content.routes.ts:8541 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate-booking-requests/from-catalog | other | session-self | server/routes/content.routes.ts:7948 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate/track-click | other | session-self | server/routes/content.routes.ts:9471 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliates/track | other | session-self | server/routes/content.routes.ts:9511 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/chat | other | session-self | server/routes/content.routes.ts:844 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/generate-blueprint | other | session-self | server/routes/content.routes.ts:767 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/generate-itinerary | other | session-self | server/routes/content.routes.ts:4848 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/generate-optimized-itineraries | other | session-self | server/routes/content.routes.ts:5390 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/itineraries/:id/save-as-trip | other | resource-owner | server/routes/content.routes.ts:5529 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/optimize-experience | other | session-self | server/routes/content.routes.ts:898 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/alerts/:id/acknowledge | other | session-self | server/routes/content.routes.ts:7585 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/alerts/:id/dismiss | other | session-self | server/routes/content.routes.ts:7603 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/booking | other | session-self | server/routes/content.routes.ts:3396 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/itinerary-generated | other | session-self | server/routes/content.routes.ts:3336 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/recruitment-click | other | session-self | server/routes/content.routes.ts:3269 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/search-event | other | session-self | server/routes/content.routes.ts:3286 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/auth/accept-terms | other | session-self | server/replit_integrations/auth/routes.ts:174 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/auth/apple/callback | other | public-or-system | server/replit_integrations/auth/appleAuth.ts:516 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/change-unverified-email | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:567 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/forgot-password | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:423 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/login | other | session-self | server/replit_integrations/auth/emailAuth.ts:304 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/auth/logout | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:617 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/register | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:135 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/resend-verification | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:540 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/reset-password | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:492 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/send-verification | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:550 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/auth/verify-email | other | public-or-system | server/replit_integrations/auth/emailAuth.ts:593 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/blog/posts/:slug/reactions | other | session-self | server/routes/blog.routes.ts:231 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/bookings | user-data | session-self | server/routes.ts:7914 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/accept-deliverable | user-data | session-self | server/routes/bookings.ts:1021 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/cancel | user-data | session-self | server/routes.ts:8721 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/components/:componentServiceId/cancel | user-data | session-self | server/routes.ts:8513 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/deliver-artifact | user-data | session-self | server/routes/bookings.ts:1090 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/request-revision | user-data | session-self | server/routes/bookings.ts:1047 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/resume-payment | user-data | session-self | server/routes/payments.routes.ts:2456 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/bulk-status | user-data | resource-owner | server/routes/bookings.ts:421 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/bookings/estimate-cost | user-data | session-self | server/routes/bookings.ts:539 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/process-cart | payments | session-self | server/routes/bookings.ts:166 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/webhooks/stripe | payments | signature | server/routes/bookings.ts:673 | Not run: fresh unsigned-request endpoint evidence is absent. |
| POST /api/bot/proposals | other | public-or-system | server/routes/bot.routes.ts:115 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/budget/calculate-tip | other | session-self | server/routes/content.routes.ts:7500 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/budget/convert-currency | other | session-self | server/routes/content.routes.ts:7486 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/checkout-verify | other | session-self | server/routes/content.routes.ts:4165 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/cleanup | other | session-self | server/routes/content.routes.ts:3972 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/refresh | other | session-self | server/routes/content.routes.ts:4131 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/verify-availability | other | session-self | server/routes/content.routes.ts:3922 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cart | user-data | resource-owner | server/routes.ts:10006 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/cart/convert-to-itinerary | user-data | resource-owner | server/routes.ts:10339 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/cart/items | user-data | resource-owner | server/routes.ts:7763 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/cart/migrate | user-data | session-self | server/routes.ts:10315 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/cart/resolve-trip | user-data | resource-owner | server/routes.ts:9803 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/chat/start | other | session-self | server/routes/content.routes.ts:581 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/chats | other | session-self | server/routes/trips.routes.ts:760 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/checkout | payments | session-self | server/routes/payments.routes.ts:1148 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/claude/full-itinerary-graph | other | session-self | server/routes/content.routes.ts:4470 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/claude/optimize-itinerary | other | session-self | server/routes/content.routes.ts:4277 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/claude/recommendations | other | session-self | server/routes/content.routes.ts:4518 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/claude/transportation-analysis | other | session-self | server/routes/content.routes.ts:4311 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/bookings/:bookingId/tasks | other | resource-owner | server/routes/concierge-task-log.routes.ts:33 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/could-not-get | other | resource-owner | server/routes/concierge-task-log.routes.ts:94 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/done | other | resource-owner | server/routes/concierge-task-log.routes.ts:90 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/traveler-ok | other | resource-owner | server/routes/concierge-task-log.routes.ts:86 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/withdraw | other | resource-owner | server/routes/concierge-task-log.routes.ts:98 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/contact | other | public-or-system | server/routes/content.routes.ts:516 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/content/:trackingNumber/flag | other | session-self | server/routes/content.routes.ts:9552 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/content/affiliate-redirect | other | session-self | server/routes/content.routes.ts:9388 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/content/checkout | other | session-self | server/routes/content.routes.ts:9373 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/contracts/:id/communication | user-data | session-self | server/routes.ts:13443 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/conversations | user-data | session-self | server/replit_integrations/chat/routes.ts:53 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/conversations/:id/messages | user-data | session-self | server/replit_integrations/chat/routes.ts:121 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/conversations/start | user-data | session-self | server/routes/conversations.routes.ts:68 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/coordination-bookings/:id/confirm | other | session-self | server/routes.ts:11670 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/coordination-states | other | resource-owner | server/routes.ts:11427 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/coordination-states/:coordinationId/bookings | other | session-self | server/routes.ts:11613 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/credits/purchase | payments | session-self | server/routes/payments.routes.ts:292 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/cross-sell-events | other | session-self | server/routes/cross-sell.routes.ts:39 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/custom-venues | other | resource-owner | server/routes/content.routes.ts:1213 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/destination-calendar/events | other | session-self | server/routes/content.routes.ts:2434 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/destination-calendar/events/:id/submit | other | session-self | server/routes/content.routes.ts:2477 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/events/:experienceId/invites | other | session-self | server/routes/guest-invites.ts:153 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/events/:experienceId/invites/send | other | session-self | server/routes/guest-invites.ts:313 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-application | other | session-self | server/routes.ts:2857 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-booking-requests | other | resource-owner | server/routes.ts:2203 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-forms | other | session-self | server/routes.ts:2969 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-requests | other | resource-owner | server/routes/booking-actions.ts:217 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-review/:shareToken/submit | other | resource-owner | server/routes/trips.routes.ts:2906 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/build-itinerary | other | resource-owner | server/routes/expert-workspace.routes.ts:584 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/collections | other | session-self | server/routes/expert-workspace.routes.ts:541 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/collections/:id/items | other | public-or-system | server/routes/expert-workspace.routes.ts:767 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/expert-workspace/content/:id/edit | other | session-self | server/routes/expert-workspace.routes.ts:808 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/library/:id/extract-places | other | session-self | server/routes/expert-workspace.routes.ts:380 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/scrape-jobs | other | public-or-system | server/routes/expert-workspace.routes.ts:981 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/expert/:expertId/tip | payments | resource-owner | server/routes.ts:6477 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/expert/ai-tasks/:taskId/approve | user-data | session-self | server/routes.ts:12896 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/ai-tasks/:taskId/regenerate | user-data | session-self | server/routes.ts:12959 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/ai-tasks/:taskId/reject | user-data | session-self | server/routes.ts:12929 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/ai-tasks/delegate | user-data | session-self | server/routes.ts:12800 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/assignments/:assignmentId/accept | user-data | session-self | server/routes/booking-actions.ts:1358 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/blog/posts/:id/sign | user-data | session-self | server/routes/blog.routes.ts:199 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/bookings/:id/complete | user-data | session-self | server/routes.ts:8380 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/bookings/:id/component-failed | user-data | session-self | server/routes.ts:8475 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/city-knowledge/answer | user-data | session-self | server/routes/city-knowledge.routes.ts:72 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/city-knowledge/part-b | user-data | session-self | server/routes/city-knowledge.routes.ts:82 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/city-knowledge/start | user-data | session-self | server/routes/city-knowledge.routes.ts:56 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/content-items | user-data | session-self | server/routes/expert-console.routes.ts:775 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/inbox/questions/:id/answer | user-data | session-self | server/routes/expert-inbox-questions.routes.ts:43 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/knowledge-nuggets | user-data | session-self | server/routes/expert-console.routes.ts:665 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/knowledge-nuggets/:id/propose-gem | user-data | session-self | server/routes/expert-console.routes.ts:704 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/local-events | user-data | session-self | server/routes/expert-local-events.routes.ts:64 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/local-events/:id/withdraw | user-data | session-self | server/routes/expert-local-events.routes.ts:114 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/neighborhood-claims | user-data | session-self | server/routes/neighborhood-claims.routes.ts:85 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/neighborhood-claims/:id/submit | user-data | session-self | server/routes/neighborhood-claims.routes.ts:116 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/ready-made | user-data | resource-owner | server/routes/ready-made.routes.ts:96 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/:id/ask-back-on-sale | user-data | session-self | server/routes/ready-made.routes.ts:1246 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/ready-made/:id/build-review | user-data | session-self | server/routes/ready-made.routes.ts:1160 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/:id/submit | user-data | session-self | server/routes/ready-made.routes.ts:1065 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/:id/withdraw | user-data | session-self | server/routes/ready-made.routes.ts:1126 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/from-trip/:tripId | user-data | resource-owner | server/routes/ready-made.routes.ts:185 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/reviews/:id/respond | user-data | session-self | server/routes.ts:8908 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/selected-services | user-data | session-self | server/routes.ts:6217 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/service-listings | user-data | session-self | server/routes.ts:6292 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/service-listings/:id/submit | user-data | session-self | server/routes.ts:6372 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/services/:id/duplicate | user-data | session-self | server/routes.ts:6915 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/services/from-template/:templateId | user-data | session-self | server/routes.ts:6980 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/specializations | user-data | session-self | server/routes.ts:6239 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/trips/:tripId/vendors | user-data | session-self | server/routes/experts.routes.ts:357 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/faqs | other | session-self | server/routes/content.routes.ts:2266 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/fever/cache/refresh-all | other | session-self | server/routes/content.routes.ts:7289 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/fever/cache/refresh/:cityCode | other | session-self | server/routes/content.routes.ts:7272 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/generated-itineraries | other | session-self | server/routes/content.routes.ts:698 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/geocode | other | session-self | server/routes/content.routes.ts:4612 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/grok/match-experts | other | session-self | server/routes/content.routes.ts:4670 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/guest-plans | other | public-or-system | server/routes/guest-plans.routes.ts:153 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/guest-plans/claim | other | session-self | server/routes/guest-plans.routes.ts:272 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/guest-plans/current/items | other | public-or-system | server/routes/guest-plans.routes.ts:204 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/handoffs/:id/accept | other | session-self | server/routes/handoff.routes.ts:418 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/approve | other | session-self | server/routes/handoff.routes.ts:261 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/authorized | other | session-self | server/routes/handoff.routes.ts:248 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/cannot-book | other | session-self | server/routes/handoff.routes.ts:451 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/changes | other | session-self | server/routes/handoff.routes.ts:270 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/decline | other | session-self | server/routes/handoff.routes.ts:432 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/deliver | other | session-self | server/routes/handoff.routes.ts:441 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/on-trip-support | other | session-self | server/routes/handoff.routes.ts:294 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/on-trip-support/confirm | other | session-self | server/routes/handoff.routes.ts:314 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/handoffs/:id/withdraw | other | session-self | server/routes/handoff.routes.ts:280 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/identity/business/create-inquiry | user-data | public-or-system | server/routes/identity.routes.ts:183 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/identity/create-session | user-data | session-self | server/routes/identity.routes.ts:24 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/identity/recheck | user-data | resource-owner | server/routes/identity.routes.ts:107 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/instagram/data-deletion | other | public-or-system | server/routes/instagram.ts:636 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/instagram/deauthorize | other | public-or-system | server/routes/instagram.ts:598 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/instagram/disconnect | other | session-self | server/routes/instagram.ts:533 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/instagram/publish | other | session-self | server/routes/instagram.ts:274 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/interests | other | session-self | server/routes/content-interests.routes.ts:28 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/invite-templates | other | session-self | server/routes/guest-invites.ts:619 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/invites/:token/delete-rsvp-details | other | public-or-system | server/routes/guest-invites.ts:573 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/invites/:token/origin | other | public-or-system | server/routes/guest-invites.ts:509 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/invites/:token/plan | other | session-self | server/routes/guest-invites.ts:592 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/invites/:token/rsvp | other | public-or-system | server/routes/guest-invites.ts:543 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/invites/:token/view | other | public-or-system | server/routes/guest-invites.ts:491 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/itinerary-comparisons | other | signature | server/routes.ts:10459 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/adopt-stop | other | resource-owner | server/routes/plancard.routes.ts:418 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/adopt-stops | other | resource-owner | server/routes/plancard.routes.ts:577 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/apply-to-cart | other | session-self | server/routes/trips.routes.ts:926 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/apply-to-trip | other | resource-owner | server/routes/plancard.routes.ts:117 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/generate | other | resource-owner | server/routes.ts:10870 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/select | other | session-self | server/routes/trips.routes.ts:897 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-items/:id/backup | other | resource-owner | server/routes/trips.routes.ts:1610 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-share/:token/suggest | other | resource-owner | server/routes/trips.routes.ts:2816 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-variants/:variantId/calculate-transport | other | session-self | server/routes/trips.routes.ts:2777 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-variants/:variantId/share | other | session-self | server/routes/trips.routes.ts:2072 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary/estimate-travel | other | session-self | server/routes/trips.routes.ts:1645 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/landing/moments/event | other | session-self | server/routes/landing.routes.ts:207 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/me/business-advisor | user-data | session-self | server/routes/demand.routes.ts:582 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/ea-invitations/:id/accept | user-data | session-self | server/routes/ea.routes.ts:790 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/ea-invitations/:id/decline | user-data | session-self | server/routes/ea.routes.ts:803 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/listings/booking-mode/decide | user-data | session-self | server/routes/booking-mode-prompt.routes.ts:42 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/offering-requests | user-data | session-self | server/routes/offering-requests.routes.ts:47 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/payment-methods/default | payments | session-self | server/routes/payment-methods.routes.ts:66 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/payment-methods/setup-intent | payments | session-self | server/routes/payment-methods.routes.ts:50 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/profile-photo | user-data | session-self | server/routes/profile-photo.routes.ts:51 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/research-prefs | user-data | session-self | server/routes/demand.routes.ts:933 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/selection-profile/reset | user-data | session-self | server/routes/content.routes.ts:1690 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/services/:serviceId/slots | user-data | session-self | server/routes/expert-console.routes.ts:274 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/services/:serviceId/slots/range | user-data | session-self | server/routes/expert-console.routes.ts:365 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/waitlist-markets | user-data | session-self | server/routes/launch-waitlist.routes.ts:178 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/memberships/checkout | other | session-self | server/routes/payments.routes.ts:3597 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/messages | user-data | session-self | server/routes/messages.ts:174 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/block/:targetUserId | user-data | session-self | server/routes/messages.ts:317 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/report/message/:messageId | user-data | session-self | server/routes/messages.ts:368 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/report/user/:targetUserId | user-data | session-self | server/routes/messages.ts:392 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/typing/:conversationId | user-data | session-self | server/routes/messages.ts:301 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/notifications/mark-all-read | user-data | session-self | server/routes/content.routes.ts:3479 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/occasions | other | session-self | server/routes/occasions.routes.ts:85 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/optimization-payments/cancel | other | session-self | server/routes/optimization.routes.ts:719 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/optimization-preview | other | session-self | server/routes/optimization.routes.ts:82 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/payouts/request | payments | session-self | server/routes/payments.routes.ts:3273 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/plan-share/:token/date-poll/votes | other | public-or-system | server/routes/plan-date-poll.routes.ts:178 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/plan-share/:token/rsvp | other | public-or-system | server/routes/plan-share.routes.ts:172 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/plans/:id/feedback | other | session-self | server/routes/feedback.routes.ts:54 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/provider-application | other | session-self | server/routes.ts:3116 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/provider-forms | other | session-self | server/routes.ts:3189 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/provider/availability | user-data | resource-owner | server/routes.ts:11303 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/provider/blackout-dates | user-data | session-self | server/routes/experts.routes.ts:484 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/bookings/:id/complete | user-data | session-self | server/routes.ts:8379 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/bookings/:id/component-failed | user-data | session-self | server/routes.ts:8474 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/bundles | user-data | session-self | server/routes/provider.routes.ts:253 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/properties | user-data | session-self | server/routes/provider.routes.ts:581 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/properties/:id/rooms | user-data | session-self | server/routes/provider.routes.ts:819 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/quotes/:quoteId/issue | user-data | session-self | server/routes/service-quotes.routes.ts:155 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/quotes/:quoteId/withdraw | user-data | session-self | server/routes/service-quotes.routes.ts:176 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/request-verification-review | user-data | session-self | server/routes.ts:4666 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services | user-data | resource-owner | server/routes.ts:4240 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/provider/services/:id/archive | user-data | session-self | server/routes.ts:5319 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/attestations | user-data | session-self | server/routes/service-attestations.routes.ts:135 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/cover-photo | user-data | session-self | server/routes.ts:7383 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/deliverable-file | user-data | resource-owner | server/routes.ts:7294 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/provider/services/:id/duplicate | user-data | session-self | server/routes.ts:6949 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/gallery-photo | user-data | session-self | server/routes.ts:7520 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/submit | user-data | session-self | server/routes.ts:5248 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/translations/:locale/approve | user-data | session-self | server/routes.ts:4174 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/translations/:locale/draft | user-data | session-self | server/routes.ts:4193 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/push/subscriptions | other | session-self | server/routes/push.routes.ts:79 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/push/test | other | session-self | server/routes/push.routes.ts:122 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/qa-sessions/:bookingId/start | other | session-self | server/routes/live-help.routes.ts:96 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/quick-start-itinerary | other | session-self | server/routes.ts:12612 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/quotes/:quoteId/accept | other | session-self | server/routes/service-quotes.routes.ts:121 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/quotes/:quoteId/decline | other | session-self | server/routes/service-quotes.routes.ts:133 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ready-made/:id/purchase | payments | session-self | server/routes/ready-made.routes.ts:1682 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/ready-made/:id/purchase/confirm | payments | resource-owner | server/routes/ready-made.routes.ts:1777 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/recommendations/:id/convert | other | session-self | server/routes.ts:9391 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/recommendations/:id/dismiss | other | session-self | server/routes.ts:9421 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/recommendations/refresh/:city | other | session-self | server/routes.ts:9375 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/reviews/:id/flag | user-data | session-self | server/routes/content.routes.ts:3516 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/routes/transit | other | session-self | server/routes/content.routes.ts:4537 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/routes/transit-multi | other | session-self | server/routes/content.routes.ts:4573 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/saved-items | user-data | session-self | server/routes/saved-items.routes.ts:38 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/saved-items/shares | user-data | session-self | server/routes/saved-items.routes.ts:90 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/saved-trips | other | session-self | server/routes/booking-actions.ts:473 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/saved-trips/:id/convert | other | session-self | server/routes/booking-actions.ts:505 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/serp/inquiry | other | session-self | server/routes/content.routes.ts:6652 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/serp/track-click | other | public-or-system | server/routes/content.routes.ts:6624 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/service-categories | other | session-self | server/routes/content.routes.ts:1120 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/service-requests | other | session-self | server/routes/service-requests.routes.ts:38 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/service-subcategories | other | session-self | server/routes/content.routes.ts:1146 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/services/:id/quote-requests | other | session-self | server/routes/service-quotes.routes.ts:83 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/services/:serviceId/reviews | other | session-self | server/routes/content.routes.ts:3534 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/shared-trips | other | session-self | server/routes/booking-actions.ts:542 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/short-links | other | resource-owner | server/routes/short-links.routes.ts:86 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/spontaneous/:id/book | other | session-self | server/routes/content.routes.ts:7743 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/spontaneous/preferences | user-data | session-self | server/routes/content.routes.ts:7709 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/stripe/connect/onboard | payments | session-self | server/routes/payments.routes.ts:3045 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/track/accommodation-preference | other | session-self | server/routes/content.routes.ts:9904 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/activity | other | session-self | server/routes/content.routes.ts:9787 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/destination-search | other | session-self | server/routes/content.routes.ts:9866 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/funnel | other | session-self | server/routes/content.routes.ts:9747 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/pageview | other | session-self | server/routes/content.routes.ts:9721 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/search | other | session-self | server/routes/content.routes.ts:9681 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/trip-enhanced | other | session-self | server/routes/content.routes.ts:9822 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/tracking/impression | other | session-self | server/routes/content.routes.ts:9657 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/:optionId/book | other | session-self | server/routes/transport-hub.routes.ts:335 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/:optionId/click | other | session-self | server/routes/transport-hub.routes.ts:446 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/seed/:variantId | other | session-self | server/routes/transport-hub.routes.ts:639 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/seed/test-variant | other | session-self | server/routes/transport-hub.routes.ts:605 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-options/click | other | session-self | server/routes/transport-hub.routes.ts:552 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-packages/generate | other | session-self | server/routes/content.routes.ts:4351 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/travelpulse/seed | other | session-self | server/routes/content.routes.ts:5918 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/travelpulse/truth-check | other | public-or-system | server/routes/content.routes.ts:5715 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/trip-context/extract | other | signature | server/routes/trip-context.routes.ts:382 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/trips | user-data | public-or-system | server/routes/trips.routes.ts:592 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/trips/:id/claim | user-data | session-self | server/routes.ts:1806 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:id/expert-advisor | user-data | resource-owner | server/routes/booking-actions.ts:744 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/generate-itinerary | user-data | resource-owner | server/routes.ts:1841 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/plan-review | user-data | resource-owner | server/routes/booking-actions.ts:1534 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/share | user-data | resource-owner | server/routes/booking-actions.ts:590 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/suggestions | user-data | session-self | server/routes/booking-actions.ts:1097 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/advisor/narration | user-data | session-self | server/routes/advisor.routes.ts:481 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/ai-planner/run | user-data | session-self | server/routes/optimization.routes.ts:224 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/ai-planner/undo | user-data | session-self | server/routes/optimization.routes.ts:263 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/anchor/promote | user-data | session-self | server/routes/plan-option-sets.routes.ts:266 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/calculate-energy | user-data | session-self | server/routes/booking-actions.ts:2186 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/checklist | user-data | session-self | server/routes/trips.routes.ts:1041 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/date-poll | user-data | session-self | server/routes/plan-date-poll.routes.ts:102 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/date-poll/close | user-data | session-self | server/routes/plan-date-poll.routes.ts:154 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/date-poll/options | user-data | session-self | server/routes/plan-date-poll.routes.ts:115 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/date-poll/pick | user-data | session-self | server/routes/plan-date-poll.routes.ts:141 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/days/:day/retime | user-data | session-self | server/routes/versions.routes.ts:174 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/expert-suggestions/accept-all | user-data | session-self | server/routes/handoff.routes.ts:355 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/flight-lookup | user-data | session-self | server/routes/trips.routes.ts:1808 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/generate-presets | user-data | session-self | server/routes/booking-actions.ts:2247 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/handoff | user-data | session-self | server/routes/handoff.routes.ts:205 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/handoff/quote | user-data | session-self | server/routes/handoff.routes.ts:183 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/comments | user-data | resource-owner | server/routes/booking-actions.ts:1779 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/items/:itemId/stay-booking/book | user-data | session-self | server/routes/plan-option-sets.routes.ts:432 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/stay-booking/cancel | user-data | session-self | server/routes/plan-option-sets.routes.ts:442 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/stay-booking/prebook | user-data | session-self | server/routes/plan-option-sets.routes.ts:422 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/itinerary-items/:itemId/fresh-facts | user-data | session-self | server/routes/content-facts.routes.ts:27 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/legs/:legId/options | user-data | session-self | server/routes/transport-legs.routes.ts:368 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets | user-data | session-self | server/routes/plan-option-sets.routes.ts:185 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/choose | user-data | session-self | server/routes/plan-option-sets.routes.ts:222 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/close | user-data | session-self | server/routes/plan-option-sets.routes.ts:236 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/options | user-data | session-self | server/routes/plan-option-sets.routes.ts:196 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/reopen | user-data | session-self | server/routes/plan-option-sets.routes.ts:246 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/suggest | user-data | session-self | server/routes/plan-option-sets.routes.ts:256 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/participants/bulk-invite | user-data | session-self | server/routes.ts:13278 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/phone-delivery/calendar | user-data | session-self | server/routes/phone-delivery.routes.ts:49 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/phone-delivery/home-screen | user-data | session-self | server/routes/phone-delivery.routes.ts:68 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/place-facts/:factId/confirm | user-data | session-self | server/routes/content-facts.routes.ts:61 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/proposals | user-data | resource-owner | server/routes/trips.routes.ts:4018 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/proposals/:id/apply | user-data | resource-owner | server/routes/trips.routes.ts:4332 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/proposals/:id/discard | user-data | session-self | server/routes/trips.routes.ts:4127 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/proposals/:id/pay | user-data | resource-owner | server/routes/trips.routes.ts:4178 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/retime-fixes/:itemId/apply | user-data | session-self | server/routes/versions.routes.ts:155 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/ride-suggestions/dismiss | user-data | resource-owner | server/routes/trips.routes.ts:3294 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/rides | user-data | resource-owner | server/routes/trips.routes.ts:3250 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/share-link | user-data | session-self | server/routes/plan-share.routes.ts:109 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/share-link/reset | user-data | session-self | server/routes/plan-share.routes.ts:123 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/slip-events | user-data | session-self | server/routes/plan-option-sets.routes.ts:277 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/stay-pick/seen | user-data | session-self | server/routes/plan-option-sets.routes.ts:456 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/transport-legs/:legId/options | user-data | session-self | server/routes/transport-legs.routes.ts:362 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/trip-pass/purchase | user-data | session-self | server/routes/trip-pass.routes.ts:77 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/trip-pass/purchase/confirm | user-data | session-self | server/routes/trip-pass.routes.ts:141 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/vendors/bulk-email | user-data | resource-owner | server/routes/trips.routes.ts:1260 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/versions/apply-days | user-data | session-self | server/routes/versions.routes.ts:79 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/versions/days/:day/restore | user-data | session-self | server/routes/versions.routes.ts:109 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/where-to-stay | user-data | session-self | server/routes/plan-option-sets.routes.ts:343 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/upsell/ai-concierge | other | session-self | server/routes/upsell.routes.ts:898 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/cart | other | session-self | server/routes/upsell.routes.ts:165 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/checkout | other | session-self | server/routes/upsell.routes.ts:792 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/click | other | public-or-system | server/routes/upsell.routes.ts:983 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/upsell/discover-date | other | public-or-system | server/routes/upsell.routes.ts:280 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/upsell/discover-location | other | public-or-system | server/routes/upsell.routes.ts:235 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/upsell/expert-review | other | session-self | server/routes/upsell.routes.ts:652 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/expert-review/endorse | other | session-self | server/routes/upsell.routes.ts:710 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/impression | other | public-or-system | server/routes/upsell.routes.ts:947 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/upsell/optimize-gate | other | session-self | server/routes/upsell.routes.ts:383 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/plancard-ontrip | other | resource-owner | server/routes/upsell.routes.ts:511 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/plancard-pretrip | other | session-self | server/routes/upsell.routes.ts:445 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/upsell/post-booking | other | session-self | server/routes/upsell.routes.ts:844 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/user-experiences | other | session-self | server/routes/content.routes.ts:2065 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/user-experiences/:id/items | other | resource-owner | server/routes/content.routes.ts:2197 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/vendors | other | session-self | server/routes.ts:2792 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/viator/availability | other | session-self | server/routes/content.routes.ts:3781 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/viator/live/click | other | session-self | server/routes/content.routes.ts:1719 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/visa/requirements | other | public-or-system | server/routes/experts.routes.ts:673 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/waitlist | other | public-or-system | server/routes/launch-waitlist.routes.ts:58 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/waitlist/unsubscribe | other | public-or-system | server/routes/launch-waitlist.routes.ts:111 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/wallet/add-credits | payments | session-self | server/routes/payments.routes.ts:286 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/webhooks/persona | other | signature | server/routes/webhooks.routes.ts:168 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/webhooks/resend | other | signature | server/routes/webhooks.routes.ts:747 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/webhooks/stripe | payments | signature | server/routes/webhooks.routes.ts:743 | Not run: fresh unsigned-request endpoint evidence is absent. |
| POST /api/webhooks/stripe-identity | other | signature | server/routes/webhooks.routes.ts:50 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/weekend-digest/unsubscribe | other | public-or-system | server/routes/weekend-digest.routes.ts:70 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /email-preferences | other | session-self | server/routes/itinerary-email-preferences.routes.ts:78 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /email-preferences/unsubscribe/:token | other | resource-owner | server/routes/itinerary-email-preferences.routes.ts:110 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /internal/jobs/availability-materialization | other | public-or-system | server/routes/internal.routes.ts:354 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/booking-auto-completion | other | public-or-system | server/routes/internal.routes.ts:311 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/booking-expiry | other | public-or-system | server/routes/internal.routes.ts:367 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/checkout-sweep | other | public-or-system | server/routes/internal.routes.ts:340 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/concierge-accept-timeout | other | public-or-system | server/routes/internal.routes.ts:460 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/content-expiry-census | other | public-or-system | server/routes/internal.routes.ts:502 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/earnings-release | other | public-or-system | server/routes/internal.routes.ts:297 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/email-outbox | other | public-or-system | server/routes/internal.routes.ts:402 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/facts-recheck | other | public-or-system | server/routes/internal.routes.ts:481 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/guest-data-retention | other | public-or-system | server/routes/internal.routes.ts:521 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/guest-plan-retention | other | public-or-system | server/routes/internal.routes.ts:542 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/handoff-timers | other | public-or-system | server/routes/internal.routes.ts:466 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/itinerary-generation-sweep | other | public-or-system | server/routes/internal.routes.ts:393 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/leg-google-coords | other | public-or-system | server/routes/internal.routes.ts:593 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/liteapi-booking-sync | other | public-or-system | server/routes/internal.routes.ts:571 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/liteapi-sync | other | public-or-system | server/routes/internal.routes.ts:548 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/market-builder | other | public-or-system | server/routes/internal.routes.ts:284 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/official-refresh | other | public-or-system | server/routes/internal.routes.ts:555 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/ready-made-recheck | other | public-or-system | server/routes/internal.routes.ts:563 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/routing-recheck | other | public-or-system | server/routes/internal.routes.ts:580 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/score-neighborhood-claims | other | public-or-system | server/routes/internal.routes.ts:420 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/stripe-reconciliation | other | public-or-system | server/routes/internal.routes.ts:322 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/travel-matrix-refresh | other | public-or-system | server/routes/internal.routes.ts:436 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/travelpayouts-report-poll | other | public-or-system | server/routes/internal.routes.ts:375 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/travelpulse-weekly | other | public-or-system | server/routes/internal.routes.ts:443 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/waitlist-retention | other | public-or-system | server/routes/internal.routes.ts:514 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/weekend-digest | other | public-or-system | server/routes/internal.routes.ts:452 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/run-occasion-drafts | other | public-or-system | server/routes/internal.routes.ts:266 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PUT /api/admin/ai-keys/:provider | admin | admin-role | server/routes/admin-ai-keys.routes.ts:82 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/ai-model-prices | admin | admin-role | server/routes/admin-ai-models.routes.ts:170 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/ai-models/:stage | admin | admin-role | server/routes/admin-ai-models.routes.ts:102 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/city-knowledge/:cityKey | admin | admin-role | server/routes/city-knowledge.routes.ts:116 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/place-coords/:placeId | admin | admin-role | server/routes/admin-place-coords.routes.ts:30 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/ticker/order | admin | admin-role | server/routes/ticker.routes.ts:147 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/anchors/:id | other | resource-owner | server/routes/trips.routes.ts:1852 | Other-category endpoint is intentionally outside the strict tested set. |
| PUT /api/destination-calendar/events/:id | other | session-self | server/routes/content.routes.ts:2452 | Other-category endpoint is intentionally outside the strict tested set. |
| PUT /api/expert/neighborhood-claims/:id/capture | user-data | session-self | server/routes/neighborhood-claims.routes.ts:103 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/expert/vendors/:vendorId | user-data | session-self | server/routes/experts.routes.ts:408 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PUT /api/me/available-now | user-data | session-self | server/routes/live-help.routes.ts:62 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/me/payout-setup | user-data | session-self | server/routes/payments.routes.ts:3246 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/plan-share/:token/date-poll/votes | other | public-or-system | server/routes/plan-date-poll.routes.ts:194 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PUT /api/plan-share/rsvps/mine | other | public-or-system | server/routes/plan-share.routes.ts:203 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PUT /api/provider/booking-requests/:requestId/respond | user-data | resource-owner | server/routes/experts.routes.ts:566 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PUT /api/provider/services/:id/availability-patterns | user-data | session-self | server/routes.ts:3852 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/blackouts | user-data | session-self | server/routes.ts:4018 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/date-ranges | user-data | session-self | server/routes.ts:3935 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/pickup-route-points | user-data | session-self | server/routes.ts:3753 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/route-points | user-data | session-self | server/routes.ts:3697 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/translations/:locale | user-data | resource-owner | server/routes.ts:4146 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PUT /api/trip-context | other | session-self | server/routes/trip-context.routes.ts:268 | Other-category endpoint is intentionally outside the strict tested set. |
| PUT /api/trips/:tripId/ai-planner/area-anchor | user-data | session-self | server/routes/optimization.routes.ts:289 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/trips/:tripId/destinations | user-data | session-self | server/routes/trips.routes.ts:549 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/trips/:tripId/itinerary-items/:itemId/lock | user-data | session-self | server/routes/trips.routes.ts:3219 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/trips/:tripId/profile-overlay | user-data | resource-owner | server/routes/trips.routes.ts:3330 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
