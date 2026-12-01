# Mutation authorization coverage report

Generated deterministically from `generated/security/mutation-auth-manifest.json` by `scripts/generate-mutation-auth-coverage.ts`.

## Coverage summary

- **Tested: 16/757**; remaining: **741**.
- Admin: **0/213**; payments: **16/31**; user-data: **0/254**; other: **0/259**.

## Methodology and live evidence

- Every unique `METHOD effectivePath` in the manifest receives exactly one tested/untested disposition; duplicate registrations are normalized to one reachable endpoint.
- Evidence state: **fresh**; manifest SHA-256: `88c580bf881d14aed2368663f550d07257317cd01117d0888c68ca2d6ca38666`; run timestamp: 2026-12-01T17:11:58.240Z.
- `admin`: **failed**, 0 exact endpoint keys, context `admin`.
- `highrisk-unauthenticated`: **failed**, 0 exact endpoint keys, context `unauthenticated`.
- `expert-provider-wrong-role`: **failed**, 0 exact endpoint keys, context `wrong-role`.
- `resource-ownership`: **failed**, 0 exact endpoint keys, context `resource-owner`.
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
| DELETE /api/admin/affiliate/partners/:id | admin | admin-role | server/routes/content.routes.ts:8982 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/categories/:id | admin | admin-role | server/routes/admin.routes.ts:4470 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/content-placement-rules/:id | admin | admin-role | server/routes/admin.routes.ts:9699 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/event-packages/:id | admin | admin-role | server/routes/admin.routes.ts:9964 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/expert-offering-types/:key | admin | admin-role | server/routes/admin.routes.ts:9030 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/guest-plans/:tripId | admin | admin-role | server/routes/admin.routes.ts:10969 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/neighborhoods/:id/coverage-targets/:categoryKey | admin | admin-role | server/routes/admin.routes.ts:10136 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/notifications/:id | admin | admin-role | server/routes.ts:14065 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/qa/checklist-progress | admin | admin-role | server/routes/admin.routes.ts:10549 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/reconciliation/exceptions/:id/suppression | admin | admin-role | server/routes/admin.routes.ts:2480 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/service-offering-types/:key | admin | admin-role | server/routes/admin.routes.ts:8978 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/service-templates/:id | admin | admin-role | server/routes/admin.routes.ts:4177 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/services/:id | admin | admin-role | server/routes/admin.routes.ts:5490 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/slow-queries | admin | admin-role | server/routes.ts:12877 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/subcategories/:id | admin | admin-role | server/routes/admin.routes.ts:4526 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/users/:id | admin | admin-role | server/routes/admin.routes.ts:6976 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/admin/waitlist/:id | admin | admin-role | server/routes/launch-waitlist.routes.ts:257 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/anchors/:id | other | resource-owner | server/routes/trips.routes.ts:1742 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/auth/account | user-data | session-self | server/replit_integrations/auth/routes.ts:220 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/blog/posts/:slug/reactions/:kind | other | session-self | server/routes/blog.routes.ts:237 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/cart | user-data | session-self | server/routes.ts:10134 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/cart/:id | user-data | session-self | server/routes.ts:10116 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/contracts/:id | user-data | session-self | server/routes.ts:13180 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/conversations/:id | user-data | session-self | server/replit_integrations/chat/routes.ts:108 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/coordination-bookings/:id | other | session-self | server/routes.ts:11488 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/coordination-states/:id | other | session-self | server/routes.ts:11386 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/custom-venues/:id | other | resource-owner | server/routes/content.routes.ts:1275 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/destination-calendar/events/:id | other | session-self | server/routes/content.routes.ts:2502 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/ea/ai-tasks/:id | admin | admin-role | server/routes/ea.routes.ts:658 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/clients/:id | admin | admin-role | server/routes/ea.routes.ts:170 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/communications/:id | admin | admin-role | server/routes/ea.routes.ts:597 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/events/:id | admin | admin-role | server/routes/ea.routes.ts:389 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/executives/:id | admin | admin-role | server/routes/ea.routes.ts:326 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/gifts/:id | admin | admin-role | server/routes/ea.routes.ts:506 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/travel/:id | admin | admin-role | server/routes/ea.routes.ts:454 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/ea/venues/:id | admin | admin-role | server/routes/ea.routes.ts:558 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| DELETE /api/emergency-contacts/:id | other | session-self | server/routes/content.routes.ts:7548 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/expert-workspace/collections/:id/items/:itemId | other | public-or-system | server/routes/expert-workspace.routes.ts:793 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| DELETE /api/expert/knowledge-nuggets/:id | user-data | session-self | server/routes/expert-console.routes.ts:710 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/ready-made/build/:id | user-data | resource-owner | server/routes/ready-made.routes.ts:329 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| DELETE /api/expert/selected-services/:serviceOfferingId | user-data | session-self | server/routes.ts:6090 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/service-listings/:id | user-data | session-self | server/routes.ts:6279 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/specializations/:specialization | user-data | session-self | server/routes.ts:6128 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/expert/vendors/:vendorId | user-data | session-self | server/routes/experts.routes.ts:447 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/faqs/:id | other | session-self | server/routes/content.routes.ts:2307 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/guest-plans/current/items/:id | other | public-or-system | server/routes/guest-plans.routes.ts:233 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| DELETE /api/invites/:inviteId | other | session-self | server/routes/guest-invites.ts:406 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/me/ea-links/:id | user-data | session-self | server/routes/ea.routes.ts:816 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/me/payment-methods/:id | payments | session-self | server/routes/payment-methods.routes.ts:85 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/me/profile-photo | user-data | session-self | server/routes/profile-photo.routes.ts:114 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/me/slots/:slotId | user-data | resource-owner | server/routes/expert-console.routes.ts:290 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| DELETE /api/me/waitlist-markets/:market | user-data | session-self | server/routes/launch-waitlist.routes.ts:191 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/messages/block/:targetUserId | user-data | session-self | server/routes/messages.ts:334 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/notifications/:id | user-data | resource-owner | server/routes/content.routes.ts:3475 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| DELETE /api/occasions/:id | other | session-self | server/routes/occasions.routes.ts:163 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/participants/:id | user-data | session-self | server/routes/content.routes.ts:7449 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/plans/:id/feedback | other | session-self | server/routes/feedback.routes.ts:74 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/provider/availability/:id | user-data | session-self | server/routes.ts:11165 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/blackout-dates/:id | user-data | resource-owner | server/routes/experts.routes.ts:511 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| DELETE /api/provider/bundles/:id | user-data | session-self | server/routes/provider.routes.ts:448 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/properties/:id | user-data | session-self | server/routes/provider.routes.ts:797 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/rooms/:id | user-data | session-self | server/routes/provider.routes.ts:932 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| DELETE /api/provider/services/:id | user-data | session-self | server/routes.ts:5154 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/push/subscriptions | other | session-self | server/routes/push.routes.ts:106 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/saved-items/:id | user-data | session-self | server/routes/saved-items.routes.ts:134 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/saved-items/shares/:shareId | user-data | session-self | server/routes/saved-items.routes.ts:108 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/transactions/:id | other | session-self | server/routes/content.routes.ts:7510 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/trips/:id | user-data | session-self | server/routes/trips.routes.ts:675 | Not run: fresh resource-owner endpoint evidence is absent. |
| DELETE /api/trips/:tripId/changes/:changeId | user-data | session-self | server/routes/plancard.routes.ts:1217 | Not run: fresh resource-owner endpoint evidence is absent. |
| DELETE /api/trips/:tripId/itinerary-items/:itemId | user-data | resource-owner | server/routes/trips.routes.ts:3434 | Not run: fresh resource-owner endpoint evidence is absent. |
| DELETE /api/trips/:tripId/option-sets/:setId/options/:optionId | user-data | session-self | server/routes/plan-option-sets.routes.ts:213 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/phone-delivery/calendar | user-data | session-self | server/routes/phone-delivery.routes.ts:59 | Not run: fresh unauthenticated endpoint evidence is absent. |
| DELETE /api/trips/:tripId/transport-legs/:legId | user-data | session-self | server/routes/transport-legs.routes.ts:394 | Not run: fresh resource-owner endpoint evidence is absent. |
| DELETE /api/upsell/expert-review/endorse | other | session-self | server/routes/upsell.routes.ts:746 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/user-experience-items/:id | other | resource-owner | server/routes/content.routes.ts:2243 | Other-category endpoint is intentionally outside the strict tested set. |
| DELETE /api/user-experiences/:id | other | session-self | server/routes/content.routes.ts:2157 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/admin/affiliate/partners/:id | admin | admin-role | server/routes/content.routes.ts:8958 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/affiliate/reconciliation/:earningId | admin | admin-role | server/routes/admin.routes.ts:5019 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/blog/posts/:id | admin | admin-role | server/routes/blog.routes.ts:169 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/bookings/auto-cancel/config | admin | admin-role | server/routes/admin.routes.ts:2560 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/bot-accounts/:id/scopes | admin | admin-role | server/routes/bot-admin.routes.ts:92 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/categories/:id | admin | admin-role | server/routes/admin.routes.ts:4357 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/concierge-task-kinds/:id | admin | admin-role | server/routes/concierge-task-kinds.routes.ts:68 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/contact-submissions/:id | admin | admin-role | server/routes/admin.routes.ts:3281 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/content-placement-rules/:id | admin | admin-role | server/routes/admin.routes.ts:9687 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/content-sources/:id | admin | admin-role | server/routes/content-sources.routes.ts:88 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/event-packages/:id | admin | admin-role | server/routes/admin.routes.ts:9937 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/evidence-thresholds/:key | admin | admin-role | server/routes/neighborhood-claims.routes.ts:311 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/experience-themes/:id | admin | admin-role | server/routes/experience-themes.routes.ts:69 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/expert-applications/:id/rejection-reason | admin | admin-role | server/routes/admin.routes.ts:3641 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/expert-applications/:id/status | admin | admin-role | server/routes/admin.routes.ts:3430 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/expert-offering-types/:key | admin | admin-role | server/routes/admin.routes.ts:9008 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/expert-templates/:id/roles | admin | admin-role | server/routes/admin.routes.ts:4232 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/fee-bands/:bandKey | admin | admin-role | server/routes/admin.routes.ts:8662 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/invoices/:invoiceNumber/status | admin | admin-role | server/routes/admin.routes.ts:5635 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/lead-routing-logs/:id/override | admin | admin-role | server/routes/admin.routes.ts:9274 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/message-reports/:id | admin | admin-role | server/routes/admin.routes.ts:8440 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/neighborhoods/:id/adjacency | admin | admin-role | server/routes/admin.routes.ts:10265 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/notifications/:id/read | admin | admin-role | server/routes.ts:14031 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/notifications/read-all | admin | admin-role | server/routes.ts:14091 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/partner-items/:table/:id | admin | admin-role | server/routes/admin.routes.ts:1670 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/payouts/:id | admin | admin-role | server/routes/admin.routes.ts:6525 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/platform-settings/:settingKey | admin | admin-role | server/routes/admin.routes.ts:9061 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/provider-applications/:id/rejection-reason | admin | admin-role | server/routes/admin.routes.ts:4064 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/provider-applications/:id/status | admin | admin-role | server/routes/admin.routes.ts:3918 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/ready-made/:id/badge | admin | admin-role | server/routes/admin.routes.ts:1712 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/reviews/:id/status | admin | admin-role | server/routes/admin.routes.ts:8522 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/service-offering-types/:key | admin | admin-role | server/routes/admin.routes.ts:8955 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/service-requests/:id | admin | admin-role | server/routes/service-requests.routes.ts:116 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/service-templates/:id | admin | admin-role | server/routes/admin.routes.ts:4155 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/services/:id/affinity-tags | admin | admin-role | server/routes/admin.routes.ts:5453 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/services/:id/featured | admin | admin-role | server/routes/admin.routes.ts:5426 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/services/:id/status | admin | admin-role | server/routes/admin.routes.ts:5400 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/subcategories/:id | admin | admin-role | server/routes/admin.routes.ts:4504 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/ticker/:id | admin | admin-role | server/routes/ticker.routes.ts:162 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/users/:id/commission-override | admin | admin-role | server/routes/admin.routes.ts:3740 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/users/:id/suspend | admin | admin-role | server/routes/admin.routes.ts:10388 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/users/:id/test-flag | admin | admin-role | server/routes/admin.routes.ts:3785 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/users/:id/unsuspend | admin | admin-role | server/routes/admin.routes.ts:10608 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/admin/users/:id/verification | admin | admin-role | server/routes/admin.routes.ts:3677 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/affiliate-booking-requests/:id | other | resource-owner | server/routes/content.routes.ts:8227 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/cart/:id | user-data | session-self | server/routes.ts:10044 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/contracts/:id | user-data | session-self | server/routes.ts:13111 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/conversations/:id | user-data | session-self | server/replit_integrations/chat/routes.ts:90 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/coordination-bookings/:id | other | session-self | server/routes.ts:11446 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/coordination-states/:id | other | session-self | server/routes.ts:11281 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/coordination-states/:id/status | other | session-self | server/routes.ts:11309 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/custom-venues/:id | other | resource-owner | server/routes/content.routes.ts:1239 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/ea/ai-tasks/:id | admin | admin-role | server/routes/ea.routes.ts:637 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/clients/:id | admin | admin-role | server/routes/ea.routes.ts:143 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/events/:id | admin | admin-role | server/routes/ea.routes.ts:376 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/executives/:id | admin | admin-role | server/routes/ea.routes.ts:313 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/gifts/:id | admin | admin-role | server/routes/ea.routes.ts:493 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/preferences | admin | admin-role | server/routes/ea.routes.ts:730 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/travel/:id | admin | admin-role | server/routes/ea.routes.ts:436 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/ea/venues/:id | admin | admin-role | server/routes/ea.routes.ts:545 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PATCH /api/emergency-contacts/:id | other | session-self | server/routes/content.routes.ts:7530 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-requests/:id/complete | other | session-self | server/routes/booking-actions.ts:450 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-review/:shareToken/acknowledge | other | resource-owner | server/routes/trips.routes.ts:2893 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-workspace/edits/:editId/submit | other | session-self | server/routes/expert-workspace.routes.ts:863 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-workspace/gaps/:id/assign | other | session-self | server/routes/expert-workspace.routes.ts:917 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert-workspace/gaps/:id/resolve | other | public-or-system | server/routes/expert-workspace.routes.ts:934 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PATCH /api/expert-workspace/library/:id/extracted-places/:index | other | resource-owner | server/routes/expert-workspace.routes.ts:426 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/expert/assignments/:assignmentId/workspace-status | user-data | resource-owner | server/routes/booking-actions.ts:1405 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/expert/bookings/:id/status | user-data | session-self | server/routes.ts:8058 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/expert/knowledge-nuggets/:id | user-data | session-self | server/routes/expert-console.routes.ts:662 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/neighborhoods | user-data | session-self | server/routes.ts:5853 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/photo | user-data | session-self | server/routes.ts:6053 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/profile | user-data | session-self | server/routes.ts:5957 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/profile-notes | user-data | session-self | server/routes.ts:5900 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/ready-made/:id | user-data | session-self | server/routes/ready-made.routes.ts:709 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| PATCH /api/expert/ready-made/build/:tripId | user-data | resource-owner | server/routes/ready-made.routes.ts:293 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| PATCH /api/expert/role | user-data | session-self | server/routes/expert-console.routes.ts:76 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/expert/service-listings/:id | user-data | session-self | server/routes.ts:6203 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/expert/services/:id/status | user-data | resource-owner | server/routes.ts:6738 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/faqs/:id | other | session-self | server/routes/content.routes.ts:2285 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/guest-plans/current | other | public-or-system | server/routes/guest-plans.routes.ts:178 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PATCH /api/guest-plans/current/items/:id | other | public-or-system | server/routes/guest-plans.routes.ts:244 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PATCH /api/itinerary-share/:token/acknowledge | other | resource-owner | server/routes/trips.routes.ts:2736 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/me/handle | user-data | resource-owner | server/routes/storefront.routes.ts:104 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/me/home-city | user-data | session-self | server/routes/occasions.routes.ts:190 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/itinerary-email-preferences | user-data | session-self | server/routes/itinerary-email-preferences.routes.ts:48 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/notification-email | user-data | session-self | server/routes/storefront.routes.ts:1706 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/preferences | user-data | session-self | server/routes/storefront.routes.ts:281 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/reviews/:id/reply | user-data | resource-owner | server/routes/review-replies.routes.ts:116 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/me/storefront | user-data | session-self | server/routes/storefront.routes.ts:354 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/travel-preferences | user-data | session-self | server/routes/storefront.routes.ts:444 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/traveler-profile | user-data | session-self | server/routes/traveler-profile.routes.ts:68 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/me/vacation | user-data | session-self | server/routes/vacation.routes.ts:74 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/messages/:messageId/read | user-data | session-self | server/routes/messages.ts:254 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/messages/conversation/:conversationId/read-all | user-data | session-self | server/routes/messages.ts:270 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/notifications/:id/read | user-data | resource-owner | server/routes/content.routes.ts:3453 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/occasions/:id | other | session-self | server/routes/occasions.routes.ts:123 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/participants/:id | user-data | resource-owner | server/routes/content.routes.ts:7385 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/participants/:id/rsvp | user-data | session-self | server/routes/content.routes.ts:7411 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/profile | user-data | session-self | server/replit_integrations/auth/routes.ts:104 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/provider-application | other | session-self | server/routes.ts:3049 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/provider/availability/:id | user-data | session-self | server/routes.ts:11141 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/bookings/:id/status | user-data | session-self | server/routes.ts:8062 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/bundles/:id | user-data | session-self | server/routes/provider.routes.ts:348 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/properties/:id | user-data | session-self | server/routes/provider.routes.ts:732 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/rooms/:id | user-data | session-self | server/routes/provider.routes.ts:885 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PATCH /api/provider/services/:id | user-data | resource-owner | server/routes.ts:4587 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/provider/settings | user-data | resource-owner | server/routes/provider.routes.ts:128 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/service-bookings/:id/document-checklist | other | session-self | server/routes.ts:8520 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/service-bookings/:id/visa-status | other | session-self | server/routes.ts:8455 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/short-links/:id | other | resource-owner | server/routes/short-links.routes.ts:192 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/transactions/:id | other | session-self | server/routes/content.routes.ts:7492 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/transport-legs/:legId/mode | other | resource-owner | server/routes/trips.routes.ts:2273 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/transport-legs/:legId/status | other | resource-owner | server/routes/plancard.routes.ts:1135 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/trips/:id | user-data | session-self | server/routes/trips.routes.ts:633 | Not run: fresh resource-owner endpoint evidence is absent. |
| PATCH /api/trips/:id/suggestions/:suggestionId | user-data | resource-owner | server/routes/booking-actions.ts:1199 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PATCH /api/trips/:tripId/expert-notes | user-data | session-self | server/routes/booking-actions.ts:1905 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/trips/:tripId/expert-traveler-note | user-data | session-self | server/routes/trips.routes.ts:3515 | Not run: fresh resource-owner endpoint evidence is absent. |
| PATCH /api/trips/:tripId/itinerary-items/:itemId | user-data | resource-owner | server/routes/trips.routes.ts:3210 | Not run: fresh resource-owner endpoint evidence is absent. |
| PATCH /api/trips/:tripId/occasion | user-data | session-self | server/routes/trips.routes.ts:3636 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PATCH /api/trips/:tripId/transport-legs/:legId | user-data | session-self | server/routes/transport-legs.routes.ts:259 | Not run: fresh resource-owner endpoint evidence is absent. |
| PATCH /api/user-experience-items/:id | other | resource-owner | server/routes/content.routes.ts:2220 | Other-category endpoint is intentionally outside the strict tested set. |
| PATCH /api/user-experiences/:id | other | resource-owner | server/routes/content.routes.ts:2108 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/admin/affiliate/partners | admin | admin-role | server/routes/content.routes.ts:8894 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/affiliate/partners/:id/approve | admin | admin-role | server/routes/admin.routes.ts:10652 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/affiliate/partners/:id/page-extract | admin | admin-role | server/routes/content.routes.ts:9000 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/affiliate/partners/:id/reject | admin | admin-role | server/routes/admin.routes.ts:10663 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/affiliate/partners/:id/scrape | admin | admin-role | server/routes/content.routes.ts:9019 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/affiliate/reconciliation | admin | admin-role | server/routes/admin.routes.ts:4985 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/drafts | admin | admin-role | server/routes/blog.routes.ts:124 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/event-guides | admin | admin-role | server/routes/blog.routes.ts:141 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts | admin | admin-role | server/routes/blog.routes.ts:109 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts/:id/publish | admin | admin-role | server/routes/blog.routes.ts:179 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts/:id/submit | admin | admin-role | server/routes/blog.routes.ts:175 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/posts/:id/withdraw | admin | admin-role | server/routes/blog.routes.ts:187 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/race-weekends | admin | admin-role | server/routes/blog.routes.ts:163 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/series-follows | admin | admin-role | server/routes/blog.routes.ts:151 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/blog/travelpulse-weekly | admin | admin-role | server/routes/blog.routes.ts:133 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bookings/:bookingId/exception-refund | admin | admin-role | server/routes/admin.routes.ts:893 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bookings/:bookingId/lost-chargeback/reconcile | admin | admin-role | server/routes/admin.routes.ts:959 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bookings/:bookingId/out-of-band-refund/clear | admin | admin-role | server/routes/admin.routes.ts:811 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bookings/:kind(service|legacy|liteapi)/:id/resolve | admin | admin-role | server/routes/admin.routes.ts:1055 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bookings/auto-cancel/run | admin | admin-role | server/routes/admin.routes.ts:2596 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-accounts | admin | admin-role | server/routes/bot-admin.routes.ts:62 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-accounts/:id/revoke | admin | admin-role | server/routes/bot-admin.routes.ts:77 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/:id/approve | admin | admin-role | server/routes/bot-admin.routes.ts:132 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/:id/assign | admin | admin-role | server/routes/bot-admin.routes.ts:171 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/:id/reject | admin | admin-role | server/routes/bot-admin.routes.ts:152 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/bot-proposals/refresh-facts/:id/approve | admin | admin-role | server/routes/bot-admin.routes.ts:217 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/catalog/ingest | admin | admin-role | server/routes/admin.routes.ts:3048 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/categories | admin | admin-role | server/routes/admin.routes.ts:4305 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/categories/:categoryId/subcategories | admin | admin-role | server/routes/admin.routes.ts:4481 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/city-knowledge/:cityKey/sign-off | admin | admin-role | server/routes/city-knowledge.routes.ts:98 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/concierge-task-kinds | admin | admin-role | server/routes/concierge-task-kinds.routes.ts:57 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-placement-rules | admin | admin-role | server/routes/admin.routes.ts:9676 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-placement-rules/auto-index | admin | admin-role | server/routes/admin.routes.ts:9712 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources | admin | admin-role | server/routes/content-sources.routes.ts:78 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/activate | admin | admin-role | server/routes/content-sources.routes.ts:96 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/deactivate | admin | admin-role | server/routes/content-sources.routes.ts:104 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/public-ok | admin | admin-role | server/routes/content-sources.routes.ts:112 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content-sources/:id/signoff | admin | admin-role | server/routes/content-sources.routes.ts:120 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content/:trackingNumber/moderate | admin | admin-role | server/routes/admin.routes.ts:5197 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content/flags/:flagId/resolve | admin | admin-role | server/routes/admin.routes.ts:5250 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/content/register | admin | admin-role | server/routes/admin.routes.ts:5142 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/coordination-states/:id/assign-coordinator | admin | admin-role | server/routes/admin.routes.ts:1376 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/coordination-states/:id/review-ledger-gap | admin | admin-role | server/routes/admin.routes.ts:1467 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/demand/onepager/:market/approve | admin | admin-role | server/routes/demand.routes.ts:855 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/demand/onepager/:market/generate | admin | admin-role | server/routes/demand.routes.ts:839 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/demand/onepager/:market/withdraw | admin | admin-role | server/routes/demand.routes.ts:871 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/destination-events/:id/approve | admin | admin-role | server/routes/admin.routes.ts:4891 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/destination-events/:id/reject | admin | admin-role | server/routes/admin.routes.ts:4917 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/digest/send-now | admin | admin-role | server/routes/admin.routes.ts:10360 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/disputes/:bookingId/refund-rejected-artifact | admin | admin-role | server/routes/admin.routes.ts:2193 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/disputes/:bookingId/reject | admin | admin-role | server/routes/admin.routes.ts:2006 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/disputes/:bookingId/uphold | admin | admin-role | server/routes/admin.routes.ts:2084 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/analyze-gaps | admin | admin-role | server/routes/admin.routes.ts:2694 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/ingest-gaps | admin | admin-role | server/routes/admin.routes.ts:2710 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/ingest-kyoto | admin | admin-role | server/routes/admin.routes.ts:2653 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/ingest-youtube | admin | admin-role | server/routes/admin.routes.ts:2744 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/intake/:id/approve | admin | admin-role | server/routes/admin.routes.ts:2985 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/intake/:id/reject | admin | admin-role | server/routes/admin.routes.ts:3075 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/publish-batch | admin | admin-role | server/routes/admin.routes.ts:3159 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/publish/:id | admin | admin-role | server/routes/admin.routes.ts:3114 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/resolve | admin | admin-role | server/routes/admin.routes.ts:3213 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/dmo/sync-registry | admin | admin-role | server/routes/admin.routes.ts:3030 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/email-outbox/:id/retry | admin | admin-role | server/routes/admin.routes.ts:10782 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/event-packages | admin | admin-role | server/routes/admin.routes.ts:9915 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experience-theme-suggestions/:id/accept | admin | admin-role | server/routes/experience-themes.routes.ts:79 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experience-theme-suggestions/:id/dismiss | admin | admin-role | server/routes/experience-themes.routes.ts:87 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experience-themes | admin | admin-role | server/routes/experience-themes.routes.ts:56 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/expert-applications/:id/city-knowledge/retake | admin | admin-role | server/routes/city-knowledge.routes.ts:134 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/expert-applications/:id/rescore | admin | admin-role | server/routes/admin.routes.ts:3599 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/expert-offering-types | admin | admin-role | server/routes/admin.routes.ts:8998 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/experts/:userId/remind-stripe | admin | admin-role | server/routes/admin.routes.ts:3908 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/gem-candidates/:id/approve | admin | admin-role | server/routes/admin.routes.ts:9580 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/gem-candidates/:id/reject | admin | admin-role | server/routes/admin.routes.ts:9623 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/gems/:id/verify | admin | admin-role | server/routes/admin.routes.ts:9560 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/gems/backfill-photos | admin | admin-role | server/routes/admin.routes.ts:432 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/handoffs/:id/assign | admin | admin-role | server/routes/handoff.routes.ts:469 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/invoices | admin | admin-role | server/routes/admin.routes.ts:5571 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/leads/:expertRequestId/assign | admin | admin-role | server/routes/admin.routes.ts:9354 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/leads/:expertRequestId/confirm | admin | admin-role | server/routes/admin.routes.ts:9457 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/markets | admin | admin-role | server/routes/admin-markets.routes.ts:187 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/markets/:slug/refresh-geography | admin | admin-role | server/routes/admin-markets.routes.ts:284 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/:id/ratify | admin | admin-role | server/routes/neighborhood-claims.routes.ts:237 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/:id/rescore | admin | admin-role | server/routes/neighborhood-claims.routes.ts:288 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/:id/return | admin | admin-role | server/routes/neighborhood-claims.routes.ts:263 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhood-claims/manual-entry | admin | admin-role | server/routes/neighborhood-claims.routes.ts:161 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhoods/:id/coverage-targets | admin | admin-role | server/routes/admin.routes.ts:10087 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/neighborhoods/backfill | admin | admin-role | server/routes/admin.routes.ts:10048 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/optimization-fees | admin | admin-role | server/routes/admin.routes.ts:9852 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/payouts | admin | admin-role | server/routes/admin.routes.ts:6419 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/payouts/:id/mark-paid | admin | admin-role | server/routes/admin.routes.ts:6764 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/place-photo-blocks | admin | admin-role | server/routes/place-photo-blocks.routes.ts:25 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/provider-services/:id/approve | admin | admin-role | server/routes/admin.routes.ts:4688 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/provider-services/:id/reject | admin | admin-role | server/routes/admin.routes.ts:4794 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/providers/:userId/remind-stripe | admin | admin-role | server/routes/admin.routes.ts:3912 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/qa/run-nightly | admin | admin-role | server/routes/admin.routes.ts:10566 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/ready-made/:id/approve | admin | admin-role | server/routes/admin.routes.ts:1527 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/ready-made/:id/reject | admin | admin-role | server/routes/admin.routes.ts:1744 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/ready-made/disputes/:purchaseId/dismiss | admin | admin-role | server/routes/admin.routes.ts:1949 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/ready-made/disputes/:purchaseId/refund | admin | admin-role | server/routes/admin.routes.ts:1844 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/reconciliation/exceptions/:id/suppression | admin | admin-role | server/routes/admin.routes.ts:2443 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/reconciliation/run-now | admin | admin-role | server/routes/admin.routes.ts:2330 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/reviews/:id/clear-response | admin | admin-role | server/routes/admin.routes.ts:8543 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/routing-queue/:requestId/confirm | admin | admin-role | server/routes/admin.routes.ts:9469 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/routing-queue/:requestId/reassign | admin | admin-role | server/routes/admin.routes.ts:9481 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/seed-categories | admin | admin-role | server/routes/admin.routes.ts:4537 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/service-offering-types | admin | admin-role | server/routes/admin.routes.ts:8945 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/service-templates | admin | admin-role | server/routes/admin.routes.ts:4110 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/staff/:userId/markets | admin | admin-role | server/routes/staff-admin.routes.ts:102 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/staff/:userId/role | admin | admin-role | server/routes/staff-admin.routes.ts:75 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/system/email-key-diagnostic | admin | admin-role | server/routes/admin.routes.ts:7677 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/system/test-email | admin | admin-role | server/routes/admin.routes.ts:7685 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/ticker | admin | admin-role | server/routes/ticker.routes.ts:131 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/trigger-digest | admin | admin-role | server/routes/admin.routes.ts:10348 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/trip-pass/issue | admin | admin-role | server/routes/admin.routes.ts:10909 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/users/:id/qa-password-reset | admin | admin-role | server/routes/admin.routes.ts:390 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/waitlist/market-opened | admin | admin-role | server/routes/launch-waitlist.routes.ts:278 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/admin/webhook-events/:stripeEventId/replay | admin | admin-role | server/routes/admin.routes.ts:1136 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/affiliate-booking-requests | other | resource-owner | server/routes/content.routes.ts:7790 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate-booking-requests/:id/claim | other | session-self | server/routes/content.routes.ts:8169 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate-booking-requests/:id/verify | other | session-self | server/routes/content.routes.ts:8522 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate-booking-requests/from-catalog | other | session-self | server/routes/content.routes.ts:7929 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliate/track-click | other | session-self | server/routes/content.routes.ts:9452 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/affiliates/track | other | session-self | server/routes/content.routes.ts:9492 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/chat | other | session-self | server/routes/content.routes.ts:844 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/generate-blueprint | other | session-self | server/routes/content.routes.ts:767 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/generate-itinerary | other | session-self | server/routes/content.routes.ts:4836 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/generate-optimized-itineraries | other | session-self | server/routes/content.routes.ts:5378 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/itineraries/:id/save-as-trip | other | resource-owner | server/routes/content.routes.ts:5517 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ai/optimize-experience | other | session-self | server/routes/content.routes.ts:898 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/alerts/:id/acknowledge | other | session-self | server/routes/content.routes.ts:7566 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/alerts/:id/dismiss | other | session-self | server/routes/content.routes.ts:7584 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/booking | other | session-self | server/routes/content.routes.ts:3384 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/itinerary-generated | other | session-self | server/routes/content.routes.ts:3324 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/recruitment-click | other | session-self | server/routes/content.routes.ts:3257 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/analytics/search-event | other | session-self | server/routes/content.routes.ts:3274 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/auth/accept-terms | other | session-self | server/replit_integrations/auth/routes.ts:164 | Other-category endpoint is intentionally outside the strict tested set. |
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
| POST /api/bookings | user-data | session-self | server/routes.ts:7768 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/accept-deliverable | user-data | session-self | server/routes/bookings.ts:1021 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/cancel | user-data | session-self | server/routes.ts:8570 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/components/:componentServiceId/cancel | user-data | session-self | server/routes.ts:8362 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/deliver-artifact | user-data | session-self | server/routes/bookings.ts:1090 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/request-revision | user-data | session-self | server/routes/bookings.ts:1047 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/:id/resume-payment | user-data | session-self | server/routes/payments.routes.ts:2421 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/bulk-status | user-data | resource-owner | server/routes/bookings.ts:421 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/bookings/estimate-cost | user-data | session-self | server/routes/bookings.ts:539 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/process-cart | payments | session-self | server/routes/bookings.ts:166 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/bookings/webhooks/stripe | payments | signature | server/routes/bookings.ts:673 | Not run: fresh unsigned-request endpoint evidence is absent. |
| POST /api/bot/proposals | other | public-or-system | server/routes/bot.routes.ts:115 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/budget/calculate-tip | other | session-self | server/routes/content.routes.ts:7481 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/budget/convert-currency | other | session-self | server/routes/content.routes.ts:7467 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/checkout-verify | other | session-self | server/routes/content.routes.ts:4153 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/cleanup | other | session-self | server/routes/content.routes.ts:3960 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/refresh | other | session-self | server/routes/content.routes.ts:4119 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cache/verify-availability | other | session-self | server/routes/content.routes.ts:3910 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/cart | user-data | resource-owner | server/routes.ts:9849 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/cart/convert-to-itinerary | user-data | resource-owner | server/routes.ts:10170 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/cart/items | user-data | resource-owner | server/routes.ts:7627 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/cart/migrate | user-data | session-self | server/routes.ts:10146 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/cart/resolve-trip | user-data | resource-owner | server/routes.ts:9646 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/chat/start | other | session-self | server/routes/content.routes.ts:581 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/chats | other | session-self | server/routes/trips.routes.ts:750 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/checkout | payments | session-self | server/routes/payments.routes.ts:1144 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/claude/full-itinerary-graph | other | session-self | server/routes/content.routes.ts:4458 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/claude/optimize-itinerary | other | session-self | server/routes/content.routes.ts:4265 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/claude/recommendations | other | session-self | server/routes/content.routes.ts:4506 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/claude/transportation-analysis | other | session-self | server/routes/content.routes.ts:4299 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/bookings/:bookingId/tasks | other | resource-owner | server/routes/concierge-task-log.routes.ts:33 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/could-not-get | other | resource-owner | server/routes/concierge-task-log.routes.ts:94 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/done | other | resource-owner | server/routes/concierge-task-log.routes.ts:90 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/traveler-ok | other | resource-owner | server/routes/concierge-task-log.routes.ts:86 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/concierge/tasks/:taskId/withdraw | other | resource-owner | server/routes/concierge-task-log.routes.ts:98 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/contact | other | public-or-system | server/routes/content.routes.ts:516 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/content/:trackingNumber/flag | other | session-self | server/routes/content.routes.ts:9533 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/content/affiliate-redirect | other | session-self | server/routes/content.routes.ts:9369 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/content/checkout | other | session-self | server/routes/content.routes.ts:9354 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/contracts/:id/communication | user-data | session-self | server/routes.ts:13163 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/conversations | user-data | session-self | server/replit_integrations/chat/routes.ts:53 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/conversations/:id/messages | user-data | session-self | server/replit_integrations/chat/routes.ts:121 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/conversations/start | user-data | session-self | server/routes/conversations.routes.ts:68 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/coordination-bookings/:id/confirm | other | session-self | server/routes.ts:11472 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/coordination-states | other | resource-owner | server/routes.ts:11229 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/coordination-states/:coordinationId/bookings | other | session-self | server/routes.ts:11415 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/credits/purchase | payments | session-self | server/routes/payments.routes.ts:288 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/cross-sell-events | other | session-self | server/routes/cross-sell.routes.ts:39 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/custom-venues | other | resource-owner | server/routes/content.routes.ts:1213 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/destination-calendar/events | other | session-self | server/routes/content.routes.ts:2434 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/destination-calendar/events/:id/submit | other | session-self | server/routes/content.routes.ts:2477 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/discovery/scan | admin | admin-role | server/routes/content.routes.ts:8690 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/ai-tasks | admin | admin-role | server/routes/ea.routes.ts:625 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/clients | admin | admin-role | server/routes/ea.routes.ts:85 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/clients/:id/push | admin | admin-role | server/routes/ea.routes.ts:186 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/clients/:id/trips | admin | admin-role | server/routes/ea.routes.ts:236 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/communications | admin | admin-role | server/routes/ea.routes.ts:585 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/events | admin | admin-role | server/routes/ea.routes.ts:355 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/executives | admin | admin-role | server/routes/ea.routes.ts:301 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/gifts | admin | admin-role | server/routes/ea.routes.ts:481 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/travel | admin | admin-role | server/routes/ea.routes.ts:424 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/ea/venues | admin | admin-role | server/routes/ea.routes.ts:533 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/events/:experienceId/invites | other | session-self | server/routes/guest-invites.ts:152 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/events/:experienceId/invites/send | other | session-self | server/routes/guest-invites.ts:311 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-application | other | session-self | server/routes.ts:2751 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-booking-requests | other | resource-owner | server/routes.ts:2097 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-forms | other | session-self | server/routes.ts:2863 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-requests | other | resource-owner | server/routes/booking-actions.ts:216 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-review/:shareToken/submit | other | resource-owner | server/routes/trips.routes.ts:2769 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/build-itinerary | other | resource-owner | server/routes/expert-workspace.routes.ts:584 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/collections | other | session-self | server/routes/expert-workspace.routes.ts:541 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/collections/:id/items | other | public-or-system | server/routes/expert-workspace.routes.ts:767 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/expert-workspace/content/:id/edit | other | session-self | server/routes/expert-workspace.routes.ts:808 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/library/:id/extract-places | other | session-self | server/routes/expert-workspace.routes.ts:380 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/expert-workspace/scrape-jobs | other | public-or-system | server/routes/expert-workspace.routes.ts:981 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/expert/:expertId/tip | payments | resource-owner | server/routes.ts:6342 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/expert/ai-tasks/:taskId/approve | user-data | session-self | server/routes.ts:12617 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/ai-tasks/:taskId/regenerate | user-data | session-self | server/routes.ts:12680 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/ai-tasks/:taskId/reject | user-data | session-self | server/routes.ts:12650 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/ai-tasks/delegate | user-data | session-self | server/routes.ts:12521 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/assignments/:assignmentId/accept | user-data | session-self | server/routes/booking-actions.ts:1357 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/blog/posts/:id/sign | user-data | session-self | server/routes/blog.routes.ts:199 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/bookings/:id/complete | user-data | session-self | server/routes.ts:8229 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/bookings/:id/component-failed | user-data | session-self | server/routes.ts:8324 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/city-knowledge/answer | user-data | session-self | server/routes/city-knowledge.routes.ts:72 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/city-knowledge/part-b | user-data | session-self | server/routes/city-knowledge.routes.ts:82 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/city-knowledge/start | user-data | session-self | server/routes/city-knowledge.routes.ts:56 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/inbox/questions/:id/answer | user-data | session-self | server/routes/expert-inbox-questions.routes.ts:43 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/knowledge-nuggets | user-data | session-self | server/routes/expert-console.routes.ts:647 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/knowledge-nuggets/:id/propose-gem | user-data | session-self | server/routes/expert-console.routes.ts:686 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/neighborhood-claims | user-data | session-self | server/routes/neighborhood-claims.routes.ts:85 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/neighborhood-claims/:id/submit | user-data | session-self | server/routes/neighborhood-claims.routes.ts:116 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/ready-made | user-data | resource-owner | server/routes/ready-made.routes.ts:79 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/:id/build-review | user-data | session-self | server/routes/ready-made.routes.ts:928 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/:id/submit | user-data | session-self | server/routes/ready-made.routes.ts:833 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/:id/withdraw | user-data | session-self | server/routes/ready-made.routes.ts:894 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/ready-made/from-trip/:tripId | user-data | resource-owner | server/routes/ready-made.routes.ts:168 | Not run: fresh ready-made author/non-author fixture evidence is absent. |
| POST /api/expert/reviews/:id/respond | user-data | session-self | server/routes.ts:8757 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/expert/selected-services | user-data | session-self | server/routes.ts:6082 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/service-listings | user-data | session-self | server/routes.ts:6157 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/service-listings/:id/submit | user-data | session-self | server/routes.ts:6237 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/services/:id/duplicate | user-data | session-self | server/routes.ts:6780 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/services/from-template/:templateId | user-data | session-self | server/routes.ts:6845 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/specializations | user-data | session-self | server/routes.ts:6104 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/expert/trips/:tripId/vendors | user-data | session-self | server/routes/experts.routes.ts:357 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/faqs | other | session-self | server/routes/content.routes.ts:2266 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/fever/cache/refresh-all | other | session-self | server/routes/content.routes.ts:7270 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/fever/cache/refresh/:cityCode | other | session-self | server/routes/content.routes.ts:7253 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/generated-itineraries | other | session-self | server/routes/content.routes.ts:698 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/geocode | other | session-self | server/routes/content.routes.ts:4600 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/grok/match-experts | other | session-self | server/routes/content.routes.ts:4658 | Other-category endpoint is intentionally outside the strict tested set. |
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
| POST /api/identity/business/create-inquiry | user-data | public-or-system | server/routes/identity.routes.ts:64 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/identity/create-session | user-data | session-self | server/routes/identity.routes.ts:18 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/instagram/data-deletion | other | public-or-system | server/routes/instagram.ts:636 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/instagram/deauthorize | other | public-or-system | server/routes/instagram.ts:598 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/instagram/disconnect | other | session-self | server/routes/instagram.ts:533 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/instagram/publish | other | session-self | server/routes/instagram.ts:274 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/invite-templates | other | session-self | server/routes/guest-invites.ts:617 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/invites/:token/delete-rsvp-details | other | public-or-system | server/routes/guest-invites.ts:571 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/invites/:token/origin | other | public-or-system | server/routes/guest-invites.ts:507 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/invites/:token/plan | other | session-self | server/routes/guest-invites.ts:590 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/invites/:token/rsvp | other | public-or-system | server/routes/guest-invites.ts:541 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/invites/:token/view | other | public-or-system | server/routes/guest-invites.ts:489 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/itinerary-comparisons | other | signature | server/routes.ts:10290 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/adopt-stop | other | resource-owner | server/routes/plancard.routes.ts:418 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/adopt-stops | other | resource-owner | server/routes/plancard.routes.ts:577 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/apply-to-cart | other | session-self | server/routes/trips.routes.ts:916 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/apply-to-trip | other | resource-owner | server/routes/plancard.routes.ts:117 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/generate | other | resource-owner | server/routes.ts:10697 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-comparisons/:id/select | other | session-self | server/routes/trips.routes.ts:887 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-items/:id/backup | other | resource-owner | server/routes/trips.routes.ts:1473 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-share/:token/suggest | other | resource-owner | server/routes/trips.routes.ts:2679 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-variants/:variantId/calculate-transport | other | session-self | server/routes/trips.routes.ts:2640 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary-variants/:variantId/share | other | session-self | server/routes/trips.routes.ts:1935 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/itinerary/estimate-travel | other | session-self | server/routes/trips.routes.ts:1508 | Other-category endpoint is intentionally outside the strict tested set. |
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
| POST /api/me/services/:serviceId/slots | user-data | session-self | server/routes/expert-console.routes.ts:256 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/services/:serviceId/slots/range | user-data | session-self | server/routes/expert-console.routes.ts:347 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/me/waitlist-markets | user-data | session-self | server/routes/launch-waitlist.routes.ts:178 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/memberships/checkout | other | session-self | server/routes/payments.routes.ts:3562 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/messages | user-data | session-self | server/routes/messages.ts:174 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/block/:targetUserId | user-data | session-self | server/routes/messages.ts:317 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/report/message/:messageId | user-data | session-self | server/routes/messages.ts:368 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/report/user/:targetUserId | user-data | session-self | server/routes/messages.ts:392 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/messages/typing/:conversationId | user-data | session-self | server/routes/messages.ts:301 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/notifications/mark-all-read | user-data | session-self | server/routes/content.routes.ts:3467 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/occasions | other | session-self | server/routes/occasions.routes.ts:85 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/optimization-payments | payments | resource-owner | server/routes/optimization.routes.ts:334 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/optimization-payments/cancel | other | session-self | server/routes/optimization.routes.ts:567 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/optimization-preview | other | session-self | server/routes/optimization.routes.ts:79 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/payouts/request | payments | session-self | server/routes/payments.routes.ts:3238 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/plans/:id/feedback | other | session-self | server/routes/feedback.routes.ts:54 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/provider-application | other | session-self | server/routes.ts:3010 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/provider-forms | other | session-self | server/routes.ts:3083 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/provider/availability | user-data | resource-owner | server/routes.ts:11113 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/provider/blackout-dates | user-data | session-self | server/routes/experts.routes.ts:484 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/bookings/:id/complete | user-data | session-self | server/routes.ts:8228 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/bookings/:id/component-failed | user-data | session-self | server/routes.ts:8323 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/bundles | user-data | session-self | server/routes/provider.routes.ts:253 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/properties | user-data | session-self | server/routes/provider.routes.ts:581 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/properties/:id/rooms | user-data | session-self | server/routes/provider.routes.ts:819 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| POST /api/provider/quotes/:quoteId/issue | user-data | session-self | server/routes/service-quotes.routes.ts:155 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/quotes/:quoteId/withdraw | user-data | session-self | server/routes/service-quotes.routes.ts:176 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/request-verification-review | user-data | session-self | server/routes.ts:4548 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services | user-data | resource-owner | server/routes.ts:4130 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/provider/services/:id/archive | user-data | session-self | server/routes.ts:5184 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/attestations | user-data | session-self | server/routes/service-attestations.routes.ts:135 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/cover-photo | user-data | session-self | server/routes.ts:7247 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/deliverable-file | user-data | resource-owner | server/routes.ts:7159 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/provider/services/:id/duplicate | user-data | session-self | server/routes.ts:6814 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/gallery-photo | user-data | session-self | server/routes.ts:7384 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/submit | user-data | session-self | server/routes.ts:5113 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/translations/:locale/approve | user-data | session-self | server/routes.ts:4064 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/provider/services/:id/translations/:locale/draft | user-data | session-self | server/routes.ts:4083 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/push/subscriptions | other | session-self | server/routes/push.routes.ts:79 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/push/test | other | session-self | server/routes/push.routes.ts:122 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/qa-sessions/:bookingId/start | other | session-self | server/routes/live-help.routes.ts:96 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/quick-start-itinerary | other | session-self | server/routes.ts:12333 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/quotes/:quoteId/accept | other | session-self | server/routes/service-quotes.routes.ts:121 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/quotes/:quoteId/decline | other | session-self | server/routes/service-quotes.routes.ts:133 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/ready-made/:id/purchase | payments | session-self | server/routes/ready-made.routes.ts:1381 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/ready-made/:id/purchase/confirm | payments | resource-owner | server/routes/ready-made.routes.ts:1476 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/recommendations/:id/convert | other | session-self | server/routes.ts:9240 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/recommendations/:id/dismiss | other | session-self | server/routes.ts:9270 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/recommendations/refresh/:city | other | session-self | server/routes.ts:9224 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/reviews/:id/flag | user-data | session-self | server/routes/content.routes.ts:3504 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/routes/transit | other | session-self | server/routes/content.routes.ts:4525 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/routes/transit-multi | other | session-self | server/routes/content.routes.ts:4561 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/saved-items | user-data | session-self | server/routes/saved-items.routes.ts:38 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/saved-items/shares | user-data | session-self | server/routes/saved-items.routes.ts:90 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/saved-trips | other | session-self | server/routes/booking-actions.ts:472 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/saved-trips/:id/convert | other | session-self | server/routes/booking-actions.ts:504 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/serp/inquiry | other | session-self | server/routes/content.routes.ts:6640 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/serp/track-click | other | public-or-system | server/routes/content.routes.ts:6612 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/service-categories | other | session-self | server/routes/content.routes.ts:1120 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/service-requests | other | session-self | server/routes/service-requests.routes.ts:38 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/service-subcategories | other | session-self | server/routes/content.routes.ts:1146 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/services/:id/quote-requests | other | session-self | server/routes/service-quotes.routes.ts:83 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/services/:serviceId/reviews | other | session-self | server/routes/content.routes.ts:3522 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/shared-trips | other | session-self | server/routes/booking-actions.ts:541 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/short-links | other | resource-owner | server/routes/short-links.routes.ts:86 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/spontaneous/:id/book | other | session-self | server/routes/content.routes.ts:7724 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/spontaneous/preferences | user-data | session-self | server/routes/content.routes.ts:7690 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/stripe/connect/onboard | payments | session-self | server/routes/payments.routes.ts:3010 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/track/accommodation-preference | other | session-self | server/routes/content.routes.ts:9885 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/activity | other | session-self | server/routes/content.routes.ts:9768 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/destination-search | other | session-self | server/routes/content.routes.ts:9847 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/funnel | other | session-self | server/routes/content.routes.ts:9728 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/pageview | other | session-self | server/routes/content.routes.ts:9702 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/search | other | session-self | server/routes/content.routes.ts:9662 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/track/trip-enhanced | other | session-self | server/routes/content.routes.ts:9803 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/tracking/impression | other | session-self | server/routes/content.routes.ts:9638 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/:optionId/book | other | session-self | server/routes/transport-hub.routes.ts:335 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/:optionId/click | other | session-self | server/routes/transport-hub.routes.ts:446 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/seed/:variantId | other | session-self | server/routes/transport-hub.routes.ts:639 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-booking-options/seed/test-variant | other | session-self | server/routes/transport-hub.routes.ts:605 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-options/click | other | session-self | server/routes/transport-hub.routes.ts:552 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/transport-packages/generate | other | session-self | server/routes/content.routes.ts:4339 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/travelpulse/ai/refresh-all | admin | admin-role | server/routes/content.routes.ts:6022 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/travelpulse/ai/refresh/:cityName/:country | admin | admin-role | server/routes/content.routes.ts:5995 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| POST /api/travelpulse/seed | other | session-self | server/routes/content.routes.ts:5906 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/travelpulse/truth-check | other | public-or-system | server/routes/content.routes.ts:5703 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/trip-context/extract | other | signature | server/routes/trip-context.routes.ts:382 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/trips | user-data | public-or-system | server/routes/trips.routes.ts:582 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/trips/:id/claim | user-data | session-self | server/routes.ts:1700 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:id/expert-advisor | user-data | resource-owner | server/routes/booking-actions.ts:743 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/generate-itinerary | user-data | resource-owner | server/routes.ts:1735 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/plan-review | user-data | resource-owner | server/routes/booking-actions.ts:1533 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/share | user-data | resource-owner | server/routes/booking-actions.ts:589 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:id/suggestions | user-data | session-self | server/routes/booking-actions.ts:1096 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/activate-transport | user-data | session-self | server/routes.ts:13868 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/advisor/narration | user-data | session-self | server/routes/advisor.routes.ts:478 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/advisors | user-data | resource-owner | server/routes/booking-actions.ts:816 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/alerts | user-data | session-self | server/routes.ts:14010 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/analytics/infer | user-data | resource-owner | server/routes/trips.routes.ts:3054 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/anchor-suggestions | user-data | session-self | server/routes/trips.routes.ts:1878 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/anchor/promote | user-data | session-self | server/routes/plan-option-sets.routes.ts:266 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/anchors | user-data | session-self | server/routes/trips.routes.ts:1626 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/anchors/:anchorId/impacts | user-data | session-self | server/routes/trips.routes.ts:1857 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/budget/calculate-split | user-data | session-self | server/routes.ts:13302 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/calculate-energy | user-data | session-self | server/routes/booking-actions.ts:2184 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/changes | user-data | session-self | server/routes/plancard.routes.ts:1099 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/contracts | user-data | session-self | server/routes.ts:13094 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/contracts/:contractId/documents | user-data | session-self | server/routes/trips.routes.ts:1058 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/day-boundaries | user-data | session-self | server/routes/trips.routes.ts:1781 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/days/:day/retime | user-data | session-self | server/routes/versions.routes.ts:174 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/emergency-contacts | user-data | session-self | server/routes.ts:13945 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/emergency/initialize | user-data | session-self | server/routes.ts:13962 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/expert-suggestions/accept-all | user-data | session-self | server/routes/handoff.routes.ts:355 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/finalize | user-data | resource-owner | server/routes/routing.routes.ts:473 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/flight-lookup | user-data | session-self | server/routes/trips.routes.ts:1671 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/generate-presets | user-data | session-self | server/routes/booking-actions.ts:2244 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/handoff | user-data | session-self | server/routes/handoff.routes.ts:205 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/handoff/quote | user-data | session-self | server/routes/handoff.routes.ts:183 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/comments | user-data | resource-owner | server/routes/booking-actions.ts:1778 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/items/:itemId/route | user-data | resource-owner | server/routes/routing.routes.ts:138 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/stay-booking/book | user-data | session-self | server/routes/plan-option-sets.routes.ts:432 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/stay-booking/cancel | user-data | session-self | server/routes/plan-option-sets.routes.ts:442 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/items/:itemId/stay-booking/prebook | user-data | session-self | server/routes/plan-option-sets.routes.ts:422 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/itinerary-items | user-data | resource-owner | server/routes.ts:13399 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/itinerary-items/:itemId/fresh-facts | user-data | session-self | server/routes/content-facts.routes.ts:27 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/itinerary/optimize-order | user-data | resource-owner | server/routes.ts:13817 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/itinerary/reorder | user-data | resource-owner | server/routes.ts:13758 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/legs/:legId/options | user-data | session-self | server/routes/transport-legs.routes.ts:390 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets | user-data | session-self | server/routes/plan-option-sets.routes.ts:185 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/choose | user-data | session-self | server/routes/plan-option-sets.routes.ts:222 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/close | user-data | session-self | server/routes/plan-option-sets.routes.ts:236 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/options | user-data | session-self | server/routes/plan-option-sets.routes.ts:196 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/:setId/reopen | user-data | session-self | server/routes/plan-option-sets.routes.ts:246 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/option-sets/suggest | user-data | session-self | server/routes/plan-option-sets.routes.ts:256 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/participants | user-data | resource-owner | server/routes.ts:12963 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/participants/bulk-invite | user-data | session-self | server/routes.ts:12999 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/phone-delivery/calendar | user-data | session-self | server/routes/phone-delivery.routes.ts:49 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/phone-delivery/home-screen | user-data | session-self | server/routes/phone-delivery.routes.ts:68 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/place-facts/:factId/confirm | user-data | session-self | server/routes/content-facts.routes.ts:61 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/proposals | user-data | resource-owner | server/routes/trips.routes.ts:3872 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/proposals/:id/apply | user-data | resource-owner | server/routes/trips.routes.ts:4186 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/proposals/:id/discard | user-data | session-self | server/routes/trips.routes.ts:3981 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/proposals/:id/pay | user-data | resource-owner | server/routes/trips.routes.ts:4032 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/reopen | user-data | resource-owner | server/routes/routing.routes.ts:600 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/retime-fixes/:itemId/apply | user-data | session-self | server/routes/versions.routes.ts:155 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/ride-suggestions/dismiss | user-data | resource-owner | server/routes/trips.routes.ts:3157 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/rides | user-data | resource-owner | server/routes/trips.routes.ts:3113 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| POST /api/trips/:tripId/slip-events | user-data | session-self | server/routes/plan-option-sets.routes.ts:277 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/stay-pick/seen | user-data | session-self | server/routes/plan-option-sets.routes.ts:456 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/transactions | user-data | session-self | server/routes.ts:13259 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/transactions/split | user-data | session-self | server/routes.ts:13276 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/transport-legs/:legId/options | user-data | session-self | server/routes/transport-legs.routes.ts:384 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/transport-legs/generate | user-data | resource-owner | server/routes/transport-legs.routes.ts:121 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/trip-pass/purchase | user-data | session-self | server/routes/trip-pass.routes.ts:77 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/trip-pass/purchase/confirm | user-data | session-self | server/routes/trip-pass.routes.ts:141 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/trips/:tripId/validate-schedule | user-data | session-self | server/routes/trips.routes.ts:1804 | Not run: fresh resource-owner endpoint evidence is absent. |
| POST /api/trips/:tripId/vendors/bulk-email | user-data | resource-owner | server/routes/trips.routes.ts:1116 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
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
| POST /api/vendors | other | session-self | server/routes.ts:2686 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/viator/availability | other | session-self | server/routes/content.routes.ts:3769 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/viator/live/click | other | session-self | server/routes/content.routes.ts:1719 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/visa/requirements | other | public-or-system | server/routes/experts.routes.ts:673 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/waitlist | other | public-or-system | server/routes/launch-waitlist.routes.ts:58 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/waitlist/unsubscribe | other | public-or-system | server/routes/launch-waitlist.routes.ts:111 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /api/wallet/add-credits | payments | session-self | server/routes/payments.routes.ts:282 | Not run: fresh unauthenticated endpoint evidence is absent. |
| POST /api/webhooks/persona | other | signature | server/routes/webhooks.routes.ts:113 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/webhooks/resend | other | signature | server/routes/webhooks.routes.ts:692 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /api/webhooks/stripe | payments | signature | server/routes/webhooks.routes.ts:688 | Not run: fresh unsigned-request endpoint evidence is absent. |
| POST /api/webhooks/stripe-identity | other | signature | server/routes/webhooks.routes.ts:47 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /email-preferences | other | session-self | server/routes/itinerary-email-preferences.routes.ts:78 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /email-preferences/unsubscribe/:token | other | resource-owner | server/routes/itinerary-email-preferences.routes.ts:110 | Other-category endpoint is intentionally outside the strict tested set. |
| POST /internal/jobs/availability-materialization | other | public-or-system | server/routes/internal.routes.ts:336 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/booking-auto-completion | other | public-or-system | server/routes/internal.routes.ts:293 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/booking-expiry | other | public-or-system | server/routes/internal.routes.ts:349 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/checkout-sweep | other | public-or-system | server/routes/internal.routes.ts:322 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/concierge-accept-timeout | other | public-or-system | server/routes/internal.routes.ts:433 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/content-expiry-census | other | public-or-system | server/routes/internal.routes.ts:475 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/earnings-release | other | public-or-system | server/routes/internal.routes.ts:279 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/email-outbox | other | public-or-system | server/routes/internal.routes.ts:384 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/facts-recheck | other | public-or-system | server/routes/internal.routes.ts:454 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/guest-data-retention | other | public-or-system | server/routes/internal.routes.ts:494 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/guest-plan-retention | other | public-or-system | server/routes/internal.routes.ts:515 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/handoff-timers | other | public-or-system | server/routes/internal.routes.ts:439 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/itinerary-generation-sweep | other | public-or-system | server/routes/internal.routes.ts:375 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/leg-google-coords | other | public-or-system | server/routes/internal.routes.ts:557 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/liteapi-booking-sync | other | public-or-system | server/routes/internal.routes.ts:535 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/liteapi-sync | other | public-or-system | server/routes/internal.routes.ts:521 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/official-refresh | other | public-or-system | server/routes/internal.routes.ts:528 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/routing-recheck | other | public-or-system | server/routes/internal.routes.ts:544 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/score-neighborhood-claims | other | public-or-system | server/routes/internal.routes.ts:402 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/stripe-reconciliation | other | public-or-system | server/routes/internal.routes.ts:304 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/travel-matrix-refresh | other | public-or-system | server/routes/internal.routes.ts:418 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/travelpayouts-report-poll | other | public-or-system | server/routes/internal.routes.ts:357 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/travelpulse-weekly | other | public-or-system | server/routes/internal.routes.ts:425 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/jobs/waitlist-retention | other | public-or-system | server/routes/internal.routes.ts:487 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| POST /internal/run-occasion-drafts | other | public-or-system | server/routes/internal.routes.ts:261 | Public-or-system boundary is intentionally outside the strict protected-endpoint test set. |
| PUT /api/admin/city-knowledge/:cityKey | admin | admin-role | server/routes/city-knowledge.routes.ts:116 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/neighborhoods/:id/lead | admin | admin-role | server/routes/admin.routes.ts:10161 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/place-coords/:placeId | admin | admin-role | server/routes/admin-place-coords.routes.ts:30 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/qa/checklist-progress | admin | admin-role | server/routes/admin.routes.ts:10528 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/testimonials/featured | admin | admin-role | server/routes/admin.routes.ts:8594 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/admin/ticker/order | admin | admin-role | server/routes/ticker.routes.ts:147 | Not run: fresh admin live-matrix evidence for this endpoint is absent. |
| PUT /api/anchors/:id | other | resource-owner | server/routes/trips.routes.ts:1715 | Other-category endpoint is intentionally outside the strict tested set. |
| PUT /api/destination-calendar/events/:id | other | session-self | server/routes/content.routes.ts:2452 | Other-category endpoint is intentionally outside the strict tested set. |
| PUT /api/expert/neighborhood-claims/:id/capture | user-data | session-self | server/routes/neighborhood-claims.routes.ts:103 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/expert/vendors/:vendorId | user-data | session-self | server/routes/experts.routes.ts:408 | Explicitly excluded in expert-provider-mutation-auth.test.ts; handler-owned real fixture is required before authorization can be claimed. |
| PUT /api/me/available-now | user-data | session-self | server/routes/live-help.routes.ts:62 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/me/payout-setup | user-data | session-self | server/routes/payments.routes.ts:3211 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/booking-requests/:requestId/respond | user-data | resource-owner | server/routes/experts.routes.ts:566 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PUT /api/provider/services/:id/availability-patterns | user-data | session-self | server/routes.ts:3744 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/blackouts | user-data | session-self | server/routes.ts:3908 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/date-ranges | user-data | session-self | server/routes.ts:3825 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/pickup-route-points | user-data | session-self | server/routes.ts:3645 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/route-points | user-data | session-self | server/routes.ts:3591 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/provider/services/:id/translations/:locale | user-data | resource-owner | server/routes.ts:4036 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
| PUT /api/trip-context | other | session-self | server/routes/trip-context.routes.ts:268 | Other-category endpoint is intentionally outside the strict tested set. |
| PUT /api/trips/:tripId/destinations | user-data | session-self | server/routes/trips.routes.ts:539 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/trips/:tripId/itinerary-items/:itemId/lock | user-data | session-self | server/routes/trips.routes.ts:3082 | Not run: fresh unauthenticated endpoint evidence is absent. |
| PUT /api/trips/:tripId/profile-overlay | user-data | resource-owner | server/routes/trips.routes.ts:3193 | Resource-owner endpoint is not one of the 33 trip or two optimization real-fixture endpoints. |
