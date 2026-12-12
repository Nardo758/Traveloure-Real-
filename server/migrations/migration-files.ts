/**
 * Canonical migration chain registration — side-effect-free.
 *
 * Keep runtime and tests on this single list. Importing from here avoids
 * pulling in the DB client during chain-integrity checks.
 *
 * ─── Authoring conventions ───────────────────────────────────────────────────
 *
 * See server/migrations/AUTHORING.md for the full authoring guide, including:
 *  • Idempotency requirements (IF NOT EXISTS, ON CONFLICT DO NOTHING)
 *  • How to handle superseded migrations (no-op SELECT 1 convention)
 *  • How to register, exclude, or delete a migration
 *
 * TL;DR on superseded migrations: if a migration is made redundant by a later
 * one shipping in the same release (before either has reached production),
 * replace its SQL body with `SELECT 1` and add a header comment explaining why.
 * This preserves ledger sequence continuity without running harmful DDL.
 * The runner emits a [Migrations][WARN] line for every no-op file it encounters.
 *
 * ─── Intentional gaps / exclusions ──────────────────────────────────────────
 *
 * 052  `052_phase5_expert_endorsements.sql` is excluded. It is a superseded
 *      duplicate schema attempt for `upsell_expert_endorsements` whose columns
 *      (service_id, offering_type_key, city_key, active) diverge from the live
 *      Drizzle schema (scope, trip_id, neighborhood_id, offering_id). CORRECTION
 *      (found by the 2026-08-29 upsell-endorsements drift investigation): the
 *      claim that "baseline migration (000) creates the table from the real
 *      schema" was WRONG — 052's CREATE TABLE was folded into 000 verbatim, so
 *      baseline carries 052's OLD shape too, not the current Drizzle shape. The
 *      real reason 052 stays excluded is unchanged (it would crash re-running
 *      052's own CREATE TABLE / partial indexes against a table that already
 *      exists) — but the live Drizzle columns were genuinely missing from the
 *      whole migration chain until `266_upsell_endorsements_schema_drift.sql`
 *      added them. Do NOT register or execute this file.
 *
 * 051  `051_affiliate_booking_trip_link.sql` was renamed
 *      060_affiliate_booking_trip_link.sql to eliminate the duplicate 051_
 *      prefix collision with 051_schema_migrations_ledger_bootstrap.sql.
 *
 * 058  Intentionally absent — the planned migration was cancelled and its DDL
 *      was folded into `057_expert_offering_type_fk.sql`. Sequence: 057 → 059.
 *
 * ─── 062–063 orphaned source-branch files (deleted, never registered) ────────
 *
 * 062  `062_concierge_booking_fee_band.sql` — an orphaned source-branch file
 *      that seeded the 'expert_concierge_booking' fee_band row. Its DDL is
 *      fully covered by the registered `064_concierge_booking_fee_band.sql`
 *      which contains identical idempotent DDL (ON CONFLICT DO NOTHING).
 *      Deleted from disk; was never registered here.
 *
 * 063  `063_seed_booking_concierge_offering_type.sql` — an orphaned source-
 *      branch file that seeded the 'booking_concierge' expert_offering_types
 *      row. Its DDL is fully covered by the registered
 *      `065_seed_booking_concierge_offering_type.sql`. Deleted from disk;
 *      was never registered here.
 *
 * ─── 067–074 source-branch / canonical consolidation audit ──────────────────
 *
 * During a branch merge, two files briefly existed for each number 067–074:
 * an older source-branch file and the newer canonical file now registered here.
 * Both sets had applied_at timestamps in the schema_migrations ledger (all DDL
 * used CREATE TABLE IF NOT EXISTS / ON CONFLICT DO NOTHING — no crashes).
 * The source-branch files have been deleted from disk; the canonical files are
 * the sole authoritative versions. Per-number audit:
 *
 * 067  Retired: `067_season_tag_on_offering_types.sql`
 *      (ALTER TABLE offering_types ADD COLUMN season_tags; superseded — the
 *      seasonal data model was redesigned as a standalone seasonal_opportunities
 *      table in 068). Canonical: `067_seed_feed_composition_settings.sql`
 *      (platform_settings seed for Discover feed composition knobs).
 *
 * 068  Retired: `068_service_demand_requests.sql`
 *      (early schema draft for demand signals; superseded by the expanded
 *      service_demand_signals table in 069). Canonical: `068_season_tags.sql`
 *      (CREATE TABLE seasonal_opportunities + indexes).
 *
 * 069  Retired: `069_demand_request_notified_at.sql`
 *      (ALTER TABLE adding notified_at column; column was incorporated directly
 *      into the CREATE TABLE in 069 instead). Canonical: `069_demand_requests.sql`
 *      (CREATE TABLE service_demand_signals + market_intelligence +
 *      pricing_intelligence + demand_signals + indexes).
 *
 * 070  Retired: `070_content_impressions.sql`
 *      (early schema for provider impression counters; superseded by the
 *      richer provider_performance_metrics table in 071). Canonical:
 *      `070_service_recommendations.sql` (CREATE TABLE service_recommendations +
 *      recommendation_conversions + service_gap_analysis + indexes).
 *
 * 071  Retired: `071_impressions_dedup_index.sql`
 *      (CREATE UNIQUE INDEX IF NOT EXISTS on the early impressions table; table
 *      was superseded so index is moot). Canonical: `071_provider_impressions.sql`
 *      (CREATE TABLE provider_performance_metrics + market_intelligence +
 *      pricing_intelligence + demand_signals + indexes).
 *
 * 072  Retired: `072_itinerary_changes_source_tracking.sql`
 *      (ALTER TABLE itinerary_changes ADD COLUMN source_type; absorbed into the
 *      CREATE TABLE in a later schema iteration). Canonical:
 *      `072_changes_tracking.sql` (CREATE TABLE content_placement_rules +
 *      indexes for admin-editable affiliate/content surface placement rules).
 *
 * 073  Retired: `073_affiliate_clicks_content_fields.sql`
 *      (ALTER TABLE affiliate_clicks ADD COLUMN content_source, content_id;
 *      columns folded into the base CREATE TABLE in 073 instead). Canonical:
 *      `073_affiliate_clicks_base.sql` (CREATE TABLE affiliate_clicks +
 *      attribution columns + indexes; the ALTER in migration 005 is idempotent
 *      whether or not this CREATE ran first).
 *
 * 074  Retired: `074_seed_feed_composition_settings.sql`
 *      (a seed attempt for platform_settings; superseded by 067 which landed
 *      the same rows with the same ON CONFLICT DO NOTHING guard). Canonical:
 *      `074_affiliate_booking_requests_base.sql` (CREATE TABLE
 *      affiliate_booking_requests + indexes; migration 060 adds trip_id FK via
 *      ALTER TABLE IF NOT EXISTS idempotently).
 *
 * ─── 075 content duplicate (deleted, removed from list) ─────────────────────
 *
 * 075  `075_seed_feed_composition_settings.sql` was byte-for-byte identical to
 *      `067_seed_feed_composition_settings.sql` (same INSERT … ON CONFLICT DO
 *      NOTHING rows). Running both was harmless (idempotent) but confusing.
 *      Consolidated into 067; 075 deleted from disk and removed from this list.
 *      Any prod DB that already has 075 in schema_migrations can leave it — the
 *      runner only fails when a listed file is absent from the ledger, not vice
 *      versa. New prod deploys should stamp 075 via the bootstrap script to
 *      avoid a "file not found" error if the ledger was captured mid-conflict.
 */
export const MIGRATION_FILES = [
  // 000: Full idempotent baseline — every Drizzle-managed table with
  // CREATE TABLE IF NOT EXISTS, CREATE TYPE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
  // and FK constraints wrapped in DO $$ EXCEPTION WHEN duplicate_object THEN NULL END $$.
  // Generated from the live schema via pg_dump --schema-only. Runs first on fresh
  // databases (CI, new deploys) so that migrations 001+ can safely reference all tables.
  // On existing deployments where the schema already exists, every statement is a no-op.
  "000_baseline_schema.sql",
  "001_guest_invite_system.sql",
  "002_transport_booking_options.sql",
  "003_fix_test_account_roles.sql",
  "004_restaurant_cache.sql",
  "005_affiliate_reconciliation.sql",
  "006_eso_canonicalization.sql",
  "007_eso_workflow_columns.sql",
  "008_content_affinity_tags.sql",
  "009_cross_sell_events.sql",
  "009b_curated_by_expert.sql",
  "010_expert_request_optimization_context.sql",
  "011_provider_services_approval_status.sql",
  "012_migrate_expert_custom_services.sql",
  "013_drop_deprecated_service_tables.sql",
  "014_itinerary_item_scheduled_date.sql",
  "015_gem_image_url.sql",
  "016_eso_target_roles.sql",
  "017_optimization_fees_event_type.sql",
  "018_concierge_requests.sql",
  "019_event_packages.sql",
  "020_commission_override.sql",
  "021_password_reset_tokens.sql",
  "022_email_verification_tokens.sql",
  "023_platform_deposit_rate.sql",
  "024_experience_template_hero_fields.sql",
  "024b_provider_commission.sql",
  "025_tab_control_config.sql",
  "025b_ai_cost_tracking.sql",
  "026_trip_collaborators.sql",
  "027_insurance_tier_fields.sql",
  "028_service_bookings_insurance_fee.sql",
  "029_review_moderation.sql",
  "030_restore_expert_service_categories.sql",
  "031_phase1_scaffold_fee_bands.sql",
  "032_phase1_category_key_column.sql",
  "033_phase1_seed_fee_bands_and_settings.sql",
  "034_phase1_reconcile_service_categories.sql",
  "035_phase1_seed_template_matrix.sql",
  "036_transport_commerce_fee_config.sql",
  "037_phase2_create_offering_types.sql",
  "038_phase2_seed_service_offering_types.sql",
  "039_phase2_seed_expert_offering_types.sql",
  "040_phase2_offering_types_completeness_gate.sql",
  "041_phase3_neighborhood_spine_scaffold.sql",
  "042_phase3_seed_neighborhoods.sql",
  "043_phase3_seed_coverage_targets.sql",
  "044_phase3_neighborhood_completeness_gate.sql",
  "045_phase1_5_tip_handling_band.sql",
  "046_phase1_5_enumerate_legacy_bands.sql",
  "047_early_adopter_commission_cutoff.sql",
  "048_phase8_offering_risk_override.sql",
  "049_phase5_upsell_engine_tables.sql",
  "050_service_bookings_service_id_nullable.sql",
  "051_schema_migrations_ledger_bootstrap.sql",
  "053_bookings_payment_intent_unique.sql",
  "054_provider_verification_gate.sql",
  "055_category_field_schema.sql",
  "056_pricing_tiers.sql",
  "057_expert_offering_type_fk.sql",
  "059_pnc_engine_lookup_index.sql",
  "060_affiliate_booking_trip_link.sql",
  "061_affiliate_offering_types.sql",
  "062_fill_offering_gaps.sql",
  "063_local_expert_planning_sort.sql",
  "064_concierge_booking_fee_band.sql",
  "065_seed_booking_concierge_offering_type.sql",
  "066_concierge_booking_fee_percent.sql",
  "067_seed_feed_composition_settings.sql",
  "068_season_tags.sql",
  "069_demand_requests.sql",
  "070_service_recommendations.sql",
  "071_provider_impressions.sql",
  "072_changes_tracking.sql",
  "073_affiliate_clicks_base.sql",
  "074_affiliate_booking_requests_base.sql",
  "076_phase2_optimizer_prices.sql",
  "077_event_coordination_profiles.sql",
  "078_user_preferred_currency.sql",
  // Source-branch files 067–074 (original names): recovered and registered at 079–086.
  // These ran in source-branch environments under their original 06x numbers but were
  // absent from MIGRATION_FILES after the merge. All SQL is idempotent so running them
  // on environments that already applied the DDL via drizzle-kit push is a no-op.
  "079_season_tag_on_offering_types.sql",
  "080_service_demand_requests.sql",
  "081_demand_request_notified_at.sql",
  "082_content_impressions.sql",
  "083_impressions_dedup_index.sql",
  "084_itinerary_changes_source_tracking.sql",
  "085_affiliate_clicks_content_fields.sql",
  "086_seed_feed_composition_settings.sql",
  // 087: Explicit seed for the 9 service-category fee bands (activities, transport,
  // accommodation, food, dining, entertainment, shopping, sightseeing, culture).
  // These cannot be delegated to 046_phase1_5_enumerate_legacy_bands.sql because
  // 046 reads from booking_fee_configs — which is empty on a blank CI database
  // (runtime-seeded, not schema-push-seeded). Without this migration, commission.ts
  // throws on any booking whose category is one of these names, crashing the
  // server on a fresh DB and silently billing at the wrong rate otherwise.
  "087_seed_category_fee_bands.sql",
  // 088: Seed the 'dining' fee_band for existing deployments where 087 is already
  // applied. The verify-fee-config-parity CI gate calls resolveCommissionRates with
  // category='dining'; without this row the resolver throws "commission band missing".
  // Idempotent (ON CONFLICT DO NOTHING) — safe on both fresh and existing DBs.
  "088_seed_dining_fee_band.sql",
  // 089: funnel_events — append-only audit table spanning T0 (anonymous) → T7 (viral).
  // Single source of truth for conversion funnel analytics. Fire-and-forget writes;
  // never block the request path. userId nullable for pre-registration T0 events.
  "089_funnel_events.sql",
  // 090: No-op — originally widened destination_seasons.average_temp to varchar(60),
  // but migration 091 supersedes this by converting the column to TEXT entirely.
  // Kept in sequence to preserve ledger continuity; SQL body is a harmless SELECT 1.
  "090_widen_destination_seasons_average_temp.sql",
  // 091: Change destination_seasons.average_temp from varchar(60) to text.
  // Removes the length cap entirely so any future temperature description fits without hitting a limit.
  "091_average_temp_to_text.sql",
  // 092: admin_notifications table for dead-end lead alerts + fallback_message on expert_requests.
  "092_admin_notifications.sql",
  // 093: Add stripe_connect_status to local_expert_forms (not_started|pending|complete).
  "093_expert_stripe_connect_status.sql",
  // 094: Add missing indexes — local_expert_forms(status), bookings(created_at),
  //      lead_routing_logs(trip_id), expert_requests(destination_city, status), users(role).
  "094_missing_indexes.sql",
  // 095: Restore service_provider category rows in service_offering_types that were
  // deleted/deactivated by a prior task. Uses ON CONFLICT DO UPDATE SET is_active = true
  // so deactivated rows are re-activated and missing rows are inserted fresh. Covers all
  // ten service_provider categories from migration 038 plus the 12 market-scoped variants.
  "095_restore_service_provider_offering_types.sql",
  // 096: Add idempotency_key column (nullable, unique partial index) to service_bookings
  // and bookings. Prevents double-charges when the same checkout fires twice (double-click,
  // network retry). Backend checks for an existing row before inserting; Stripe receives the
  // same key so it deduplicates the PaymentIntent on its side too.
  "096_idempotency_key_bookings.sql",
  // 097: webhook_events table — durable log of every Stripe webhook received.
  // Enables deduplication (stripe_event_id UNIQUE), manual reconciliation via
  // GET /api/admin/webhooks/unprocessed, and daily gap-check vs Stripe's event API.
  "097_webhook_events.sql",
  // 098: dispute_id + dispute_reason columns on bookings for chargeback tracking.
  "098_bookings_dispute_columns.sql",
  // 099: Partial unique index on bookings(expert_id, booking_date, booking_time) WHERE all NOT NULL.
  // Prevents two travelers booking the same expert slot simultaneously. The application layer
  // wraps the slot-check + insert in a transaction; this index is the ultimate DB safety net,
  // converting a race-condition duplicate into a 23505 unique_violation → 409 response.
  "099_bookings_expert_slot_unique.sql",
  // 100: Add expert_concierge fee band to fee_bands table.
  // resolveCommissionRates({ source:'expert', category:'expert_concierge' }) is called by
  // concierge-router.service.ts on every /api/concierge/quote request.  Without this band
  // the call throws "commission band missing" → 500 → EscalationCTA availability check
  // silently fails → traveler always sees instant-confirm copy even when no expert exists.
  // Rate mirrors expert_standard (25% platform / 75% expert). ON CONFLICT DO NOTHING.
  "100_expert_concierge_fee_band.sql",
  // 101: Add metadata JSONB column to admin_notifications.
  // Stores a structured AI cost breakdown (total spend, request count, per-source breakdown)
  // on lead_unassigned notifications so admins can see how much AI spend was incurred in
  // the 5-minute window before each dead-end routing event. Column is nullable — existing
  // rows and non-cost notification types stay NULL.
  "101_admin_notifications_metadata.sql",
  // 102: Soft-delete columns on users table (is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  // deleted_at TIMESTAMP nullable). Hard deletes on users are prohibited — booking,
  // Stripe, and tax records must persist for financial/legal compliance. Soft-delete
  // anonymizes PII (email renamed to deleted_{id}@deleted) while keeping all FK refs intact.
  // Partial index on (is_deleted=TRUE) keeps support/recovery lookups fast.
  "102_user_soft_delete.sql",
  // 103: source, external_campaign_id, last_synced_at columns on affiliate_partners.
  // Lets synced Partnerize campaigns be distinguished from manual/scraper partners
  // (source='partnerize') and re-synced idempotently (unique index on external_campaign_id).
  "103_partnerize_affiliate_source.sql",
  // Flags AI-populated transport booking options generated from a synced
  // Partnerize campaign so the client can surface the "book with an expert"
  // CTA alongside the direct affiliate link for those offers.
  "104_transport_booking_partnerize_columns.sql",
  // 105: Suspension columns on users table (is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  // suspended_at TIMESTAMP nullable, suspension_reason VARCHAR(500) nullable).
  // Suspension is a temporary, recoverable block distinct from soft-delete — PII is NOT
  // anonymized. All login paths and isAuthenticated check isSuspended and return HTTP 403.
  // Admin actions: PATCH /api/admin/users/:id/suspend and /unsuspend.
  "105_user_suspended_flag.sql",
  // 106: qa_run_snapshots table — stores each nightly (or manual) QA run.
  // Enables diff reporting (new failures / newly passing) and the dashboard badge
  // showing last run timestamp and pass/fail counts on the QA Checklist page.
  // Triggered nightly at ~02:00 UTC via the NightlyQA scheduler, or on-demand
  // via POST /api/admin/qa/run-nightly.
  "106_qa_run_snapshots.sql",
  // 107: offering_type_key on local_expert_forms (FK → expert_offering_types)
  // and service_provider_forms (FK → service_offering_types) — the canonical
  // /earn selection the signup forms previously dropped (structural brief
  // Phase 1a, D5a). Also repairs the missing unique constraint on
  // service_offering_types.offering_type_key that schema.ts declares but the
  // shipped DDL lacked (guarded: refuses on duplicate keys). Two parallel
  // catalogs, two FKs — never one shared reference.
  "107_signup_offering_type_key.sql",
  // 108: has_insurance (nullable boolean) on service_provider_forms — the
  // provider application's self-attested insurance flag, previously collected
  // and silently dropped (structural brief Phase 1b, D4). Sits where the
  // FEE-2 brief's admin-validated insurance_tier evidence will live; NULL =
  // pre-108 "never asked", distinct from explicit false.
  "108_provider_has_insurance.sql",
  // 109: delivery_method row remap + CHECK, both provider_services and
  // service_templates (structural brief Phase 1d, remap table approved
  // Jul 11 2026). Remaps video-call→video, in-person→in_person,
  // document→pdf and digital→pdf (flattens; neither added to the enum —
  // 'digital' was surfaced by this migration's own refusal guard firing
  // on a single dev row in the Replit workspace DB); CHECK locks the D3a
  // canonical set (pdf, video, call, in_person, voice_notes,
  // async_messaging, hybrid; NULL allowed) atomically with the remap.
  // Guarded: REFUSES on any unmapped value rather than half-applying.
  // Companion code change: CANONICAL_TEMPLATES seeder literals
  // 'document'→'pdf' so fresh environments seed CHECK-clean rows.
  "109_delivery_method_remap_and_check.sql",
  // Migration 110 — Marketplace activation, Phase A (shared approval queue = Phase 4's
  // queue). Adds the provider_services approval column set (approval_status draft→submitted
  // →approved/rejected, submitted_at/reviewed_at/reviewed_by/rejection_reason) to
  // expert_templates so ONE admin queue gates both tables; backfills is_published=true rows
  // to 'submitted' (nothing grandfathered — see migration comment for the "published→needs
  // approval" effect). Adds a CHECK on expert_templates.approval_status and on
  // template_purchases.status (enumerated set: pending_payment, completed, refunded) and flips
  // the purchase-status default off 'completed' → 'pending_payment'. provider_services untouched
  // (already grandfathered 'approved'; Phase 4 wires its read-gate). Guarded/idempotent.
  "110_expert_template_approval_and_purchase_status.sql",
  // Migration 111 — F2 born-approved fix (approval lifecycle D1a CLOSED). Flips the
  // provider_services.approval_status DB column default 'approved' → 'submitted' so new
  // listings are born submitted (enter the existing /api/admin/provider-services admin review queue),
  // never born-approved. FUTURE-INSERTS-ONLY: no UPDATE over existing rows — the live
  // catalog is grandfathered 'approved' (zero outage). Pairs with the ORM default flip
  // (shared/schema.ts:578), the createProviderService server-side clamp (never trust the
  // client for 'approved'), and the completed public read-gate. Idempotent (SET DEFAULT is
  // naturally idempotent); guarded no-op if the column is already 'submitted'.
  "111_provider_services_born_submitted.sql",
  // Migration 112 — Escrow spine Phase 1 (docs/design/escrow-spine.md): unify the earning ledger
  // vocabulary across expert_earnings + provider_earnings to held/releasable/paid_out/reversed, add
  // dispute_state, add a status CHECK, flip the default to 'held'. PURE unification — releasability
  // stays computed from available_at in the summaries, so pre/post balances are identical (non-paid_out
  // statuses remap to 'held'; 'available'+available_at<=now stays releasable via the summary, 'pending'
  // stays non-releasable). 'releasable'/'reversed' are CHECK-allowed forward-compat for Phase 2/4.
  // Guarded/idempotent; affiliate ledger untouched.
  "112_escrow_earning_status_unify.sql",
  // Migration 113 — Escrow spine Phase 2b: unstick the held-NULL earnings that migration 112 left
  // without a clearance date. Backfills available_at = created_at + per-surface window (matching
  // config/earnings-hold.config.ts) on status='held' AND available_at IS NULL AND not disputed, so
  // the Phase-2 release job can finally clear these real, owed earnings. Makes them ELIGIBLE, not
  // paid (payout is admin-initiated). Guarded/idempotent.
  "113_escrow_backfill_stuck_held.sql",
  // Migration 114 — Kyoto Knowledge-Bar scored expertise gate (Phase 1). Adds nullable
  // knowledge_score jsonb + knowledge_scored_at to local_expert_forms to hold the AI-scored rubric
  // result over the knowledge-proof answers. ADVISORY: decision support for the admin queue, does
  // not auto-gate approval. Nullable/no-default so existing rows are simply "unscored". Idempotent.
  "114_kyoto_knowledge_score.sql",
  // Migration 115 — purge fabricated Fever MOCK events (source_type='fever' AND source_id LIKE
  // 'mock-%') from destination_events. Without API credentials the Fever refresher generated
  // fake events and wrote them born-'approved' onto the public By-Date calendar daily
  // (fabricated-content class, §13 family). Companion code guard: fever-cache.service skips
  // entirely when unconfigured (sibling-provider pattern). Real Fever rows untouched. Idempotent.
  "115_purge_fever_mock_events.sql",
  // Migration 116 — content_impressions completion for the feed-measurement endpoint.
  // The table itself was created by 082 but NEVER had a writer (the client impression
  // tracker POSTed to a nonexistent /api/tracking/impression — every card's
  // sourceImpressionId was null). Companion code change adds the endpoint; this migration
  // completes the table: session_id NOT NULL (guarded), the UNIQUE dedup index
  // (session_id, content_type, content_id) the client hook's contract promises (falls back
  // to non-unique + NOTICE if dupes pre-exist), and a created_at index. (content_type,
  // content_id) reads ride 082's idx_ci_content prefix. Analytics-only — no money
  // semantics, fire-and-forget writes. Guarded/idempotent.
  "116_content_impressions_tracking.sql",
  // Migration 117 — activate the built-but-dark DMO content layer (Expert Workspace).
  // Creates the 7 DMO tables (dmo_sources, dmo_raw_content, expert_dmo_collections,
  // expert_dmo_collection_items, expert_dmo_edits, content_gap_alerts, dmo_scrape_jobs).
  // The schema + routes + crawler already shipped in shared/schema.ts and
  // server/content/*, but this DDL lived unregistered in the legacy top-level
  // migrations/ dir (0010_add_dmo_content_layer.sql), so the tables never existed at
  // runtime and every DB-backed /api/expert-workspace endpoint errored. Relocated here
  // and registered so runMigrations() is authoritative. All CREATE TABLE IF NOT EXISTS +
  // ADD CONSTRAINT / CREATE INDEX IF NOT EXISTS — idempotent, no CHECK constraints (no
  // publish-time push trap). Born-hidden by design (discover_page_visible=false until
  // expert review — the D1a lesson). Ingestion is Kyoto-scoped per §12; the table set is
  // market-agnostic scaffolding.
  "117_add_dmo_content_layer.sql",
  // Migration 118 — DMO admin-intake gate ("B"). Aligns the dmo_raw_content
  // expert_workspace_visible DB DEFAULT with the ORM (now false): scraped content is born hidden
  // from experts until an admin approves it into the library. Default-only change, no backfill
  // (existing rows grandfathered — the F2 pattern), no CHECK (no publish-time push trap).
  "118_dmo_admin_intake_gate.sql",
  // Migration 119 — provider-hub Phase 2: transport_provided disclosure on provider_services
  // (yes/no/not_applicable). When a traveler meets the provider at the meeting point, the provider
  // declares whether transport is provided; surfaced on service-detail. New column with a DEFAULT so
  // existing rows are born 'not_applicable' (no CHECK violation); the CHECK lives only in the
  // migration, not schema.ts (no publish-time push trap — migration-109 pattern). Guarded/idempotent.
  "119_provider_services_transport_provided.sql",
  // Migration 120 — provider-hub Phase 3: link itinerary_items to a bookable platform service via a
  // nullable provider_service_id FK (ON DELETE SET NULL). Lets an expert drop an approved platform
  // service from the Workstation catalog onto the trip and keep it traceable/bookable. Additive
  // nullable column, no default/backfill/CHECK → no publish-time push trap. Guarded/idempotent.
  "120_itinerary_items_provider_service_link.sql",
  // Migration 121 — provider-hub Phase 4: partner-level admin approval on affiliate_partners
  // (draft/submitted/approved/rejected + review fields). Affiliate content is admin-gated ONCE per
  // partner; products inherit. Born 'submitted'; existing ACTIVE partners grandfathered 'approved'
  // (F2 pattern, no outage). Public reads gate on 'approved', admin reads ungated. CHECK lives only
  // in the migration and every existing row is set valid here → no publish-time push trap. Guarded.
  "121_affiliate_partner_approval.sql",
  // Phase 4.1 (§7/§8): seed coordination_floor ($499 flat) + coordination_percent (0.08)
  // fee_bands so the event-coordination fee constants become admin-editable. Idempotent
  // ON CONFLICT DO NOTHING; resolveCoordinationFee reads these with a code-constant fallback,
  // so behavior-neutral on apply. No schema/CHECK change → no publish-time push trap.
  "122_coordination_fee_bands.sql",
  // Traveler-submitted service requests ("request a service that doesn't exist yet").
  // New table + status CHECK created together (no legacy rows) → no publish-time push trap.
  "123_service_requests.sql",
  // Migration 124 — FEE-2 Phase 2: relocate insurance config read from booking_fee_configs
  // to platform_settings. Seeds three keys (insurance_enabled="false", insurance_rate_percent="0",
  // insurance_applies_to="[]") matching the booking_fee_configs column defaults exactly —
  // behavior-neutral on apply. ON CONFLICT DO NOTHING: idempotent on dev (where 124 was previously
  // applied then the file was deleted) and runs once on prod. booking_fee_configs is retained for
  // its other 7 readers (transport commission, startup seed, tip commission, etc.); only
  // commission.ts:resolveInsuranceFromCategory was migrated. platform_settings is the interim home
  // until FEE-2 Phase 1 ships the admin-validated insurance_tier (see CLAUDE.md §6). No schema/CHECK
  // change → no publish-time push trap. Closes the #819 / FEE-2 gate.
  "124_insurance_platform_settings.sql",
  // Migration 125 — Coordination fee CAPTURE + paid-signal ledger (CLAUDE.md §7 "Quote-only →
  // CAPTURED", ratified Jul 22, 2026). Adds coordination_fee_credits (one row per PAID Event-branch
  // optimize fee, applied once against a coordination charge) + fee-payment columns on
  // coordination_states (fee_payment_status CHECK unpaid|pending|paid, fee_payment_intent_id,
  // fee_amount_cents, fee_credit_cents, fee_paid_at). New table + new columns default 'unpaid'/0, so
  // the CHECK has no legacy rows to violate → no publish-time push trap. Enables the §14/§15-clean
  // POST /api/coordination-states/:id/pay (+ /pay/confirm).
  "125_coordination_fee_payments.sql",
  // Migration 126 — Tighten coordination_fee_credits event scoping (CLAUDE.md §7 follow-ups resolved).
  // Adds idx_coord_fee_credits_event_scoped on (user_id, event_type, created_at) WHERE consumed IS NULL
  // for the new multi-credit, event-scoped claim query. The event_type column exists from migration 125;
  // legacy credits (event_type IS NULL) remain eligible for any engagement (backward-compatible).
  // Companion code change: getAvailableCoordinationCreditCents + claimCoordinationCredit now accept
  // eventType, sum ALL eligible credits (not just the newest), and cap consumption at the gross fee.
  "126_coordination_credit_event_scoping.sql",
  // Migration 127 — Expand fee_payment_status CHECK to include 'refunded'. Migration 125 created the
  // CHECK with only ('unpaid','pending','paid'). The admin refund endpoint (POST
  // /api/coordination-states/:id/refund) sets fee_payment_status = 'refunded', which violated the
  // old constraint at runtime. Idempotent: drops and recreates the constraint by name.
  // (Originally authored as 126; renumbered to 127 after 126 was taken by coordination_credit_event_scoping.)
  "127_coordination_fee_refunded_status.sql",
  // Migration 128 — Add revenue_reversal_missing boolean flag to coordination_states. Set to true
  // when a fee refund completes (Stripe + state marked refunded + credit released) but no
  // platform_revenue row exists to reverse (reversedRevenueRows = 0 with feeCents > 0). Admins
  // see a warning badge in the concierge panel and can investigate the ledger gap. Idempotent:
  // ADD COLUMN IF NOT EXISTS.
  "128_coordination_revenue_reversal_missing.sql",
  // Migration 129 — Content location normalization, Lane A Phase 1. Adds four ADDITIVE NULLABLE
  // columns to provider_services (latitude/longitude DECIMAL(10,7), city VARCHAR, location_precision
  // VARCHAR) + a NEVER-FABRICATES backfill from city_neighborhoods centroids (109/109 rows have
  // centroid_lat/lng NOT NULL). No DB CHECK / no NOT NULL / no DEFAULT → no publish-time drizzle-push
  // trap (migration-124/125 additive posture). Backfill: provider_services.neighborhood is a SLUG
  // (soft reference into city_neighborhoods.slug — globally unique), matched slug-first then name
  // (LOWER(TRIM), the 011/012 pattern); a match sets lat/lng/city + location_precision =
  // 'neighborhood_centroid'; a miss leaves all four NULL (NULL is the honest state — the
  // location='Unknown' lesson; no city-center fallback). Coverage/upsell engine does NOT read these
  // for pricing/matching, and the ~14 free-text ilike location readers are left untouched (columns
  // ADDED, not repurposed). Guarded/idempotent.
  "129_provider_services_location_coordinates.sql",
  // 130: TripContext server persistence (Trip-Strip P2/E2) — additive new table
  // trip_contexts (user_id PK -> users, context jsonb, updated_at). No CHECK ->
  // no publish-time push trap. See CLAUDE.md migration-130 note.
  "130_trip_contexts.sql",
  // 131: Content availability tagging + CTA booking classifier (remediation P1) — four ADDITIVE
  // NULLABLE columns on affiliate_products (availability_status, available_from, available_to,
  // booking_type). No DB CHECK → no publish-time push trap; enum value sets validated at zod layer.
  // No backfill (§13 — the 9 existing products stay NULL until a real admin tagging pass).
  "131_affiliate_availability_and_cta.sql",
  // 132: DMO content in the central content system (approach A) — adds 'dmo_content' to the
  // content_type enum (idempotent ADD VALUE, migration-0009 pattern) so DMO/scraped research can be
  // registered into content_registry as the 'sourced' origin. EXPERT-WORKSPACE-ONLY: sourced content
  // is hard-excluded from the traveler resolver (content-query.service.ts) + not in any surface map.
  // Additive, no CHECK → no publish-time push trap.
  "132_content_type_dmo_content.sql",
  // 133: Ready-Made Trips (Trips by Locals) Phase 1 — trips.author_id + itinerary_items.gem_id
  // (additive nullable), four NEW tables (ready_made_trips/ready_made_purchases/boards/board_items —
  // CHECKs created WITH the tables, no legacy rows → no publish-push trap), 'ready_made_trip' fee band
  // (platform take 0.25, max 0.25 = the 75% expert floor). See spec v3 + authoring brief v1.1.
  "133_ready_made_trips.sql",
  // 134: ready_made_trips.plan_type (additive nullable, no CHECK/DEFAULT — no publish-push trap).
  // The "Type of Plan" line of the store's quality structure; required by the submit gate, vocab
  // validated in code (shared/ready-made-plan-types.ts).
  "134_ready_made_plan_type.sql",
  // 135: clone_trip_id FK → ON DELETE SET NULL (constraint swap, no data/CHECK — no publish trap).
  // Without it, revoking a refunded clone OR a buyer deleting their own cloned trip 23503'd.
  "135_ready_made_clone_fk_set_null.sql",
  // 136: users.handle (additive nullable + UNIQUE, no CHECK — no publish-push trap). The public
  // storefront identity (/p/{handle}, backoffice Phase 1a). Format + reserved words enforced in
  // storefront.routes.ts, deliberately NOT a DB CHECK.
  "136_users_handle.sql",
  // 137: expert-review tier fees → fee_bands (F3; closes §14 A1 filed follow-up). Seed-only,
  // ON CONFLICT DO NOTHING, no CHECK — no publish-push trap. Code constants remain as the
  // documented safe-failure fallback.
  "137_expert_review_fee_bands.sql",
  // 138: R1/F5 — seed the 4 fee-category bands the checkout slug mapper can emit but nothing
  // seeded (transportation/flights/car_rental/insurance); the fail-loud resolver 500'd those
  // carts. Seed-only, ON CONFLICT DO NOTHING, no CHECK — no publish-push trap.
  "138_missing_category_fee_bands.sql",
  // 139: short_links — backoffice S3 short-link + click store. New table, additive, no CHECK
  // (target_type vocabulary is app-enforced) — no publish-time push trap.
  "139_short_links.sql",
  // 140: seed platform_settings.storefront_require_verified ('false') — the V.1 admin-switchable
  // gate on public /p/{handle} storefront visibility, checked in storefront.routes.ts
  // loadStorefront(). Seed-only, ON CONFLICT DO NOTHING, no CHECK — no publish-push trap.
  // Fail-open default preserves today's behavior until an admin flips it once V.2/V.3
  // verification-flow sequencing lands.
  "140_storefront_require_verified_setting.sql",
  // 141: service_bookings.acquisition_ref (additive nullable, no CHECK/DEFAULT — no publish-push
  // trap) — S4 acquisition attribution. The existing `source` column gains its first writer at
  // checkout (server-derived vocabulary direct|link|cross_sell); ref = short_links.code (soft).
  "141_booking_acquisition_ref.sql",
  // 142: R6 — expert_review_expert_share fee band (default 0.75): the reviewing expert's share of
  // a paid expert-review fee, credited at request completion; platform keeps the remainder.
  // Seed-only, ON CONFLICT DO NOTHING, no CHECK — no publish-push trap.
  "142_expert_review_split_band.sql",
  // 143: R4 (F7) — affiliate_standard fee band (default 0.70 platform / 0.30 expert): the internal
  // platform/expert split applied to an affiliate-facilitated booking's commission at confirm-time
  // ledger write (createAffiliateEarning, server/routes/content.routes.ts). Seed-only, ON CONFLICT
  // DO NOTHING, no CHECK — no publish-push trap.
  "143_affiliate_split_fee_bands.sql",
  // 144: X1 — provider_services.cancellation_policy_type (additive nullable VARCHAR(30), no CHECK,
  // no DEFAULT, no backfill — app-enforced vocabulary). Closes the §13 hardcoded-copy arm: adds a
  // structured policy TYPE (flexible|moderate|strict|non_refundable) alongside the pre-existing
  // free-text `cancellation_policy` column (migration 011), so live surfaces can render a real
  // per-offering badge instead of the fabricated "free cancellation / instant confirmation / 24-7
  // support" trio (already removed from expert-detail.tsx by #200; service-detail.tsx never showed
  // any policy at all — NULL is the honest default, not a fabricated claim).
  "144_service_cancellation_policy.sql",
  // 145: C3 slot-aware checkout — additive nullable slot_id on cart_items + service_bookings
  // (FK -> vendor_availability_slots ON DELETE SET NULL; idempotent dup-object guard). No
  // CHECK/DEFAULT/backfill — no publish-push trap. Capacity enforcement is the atomic
  // storage.bookSlot claim (§15), not a constraint.
  "145_slot_aware_checkout.sql",
  // 146: users.stripe_customer_id (additive nullable, no CHECK — no publish-push trap) —
  // FP-1 frictionless payments: the durable Stripe Customer anchor for saved cards +
  // off-session one-click charges. Cards stay in Stripe's vault; we store only this token.
  "146_users_stripe_customer_id.sql",
  // 147: repair the phantom-column Stripe Connect chain — users.stripe_account_id/
  // stripe_account_status/can_receive_payments were read+written by storage.getUserStripeAccount/
  // updateUserStripeAccount (status, onboard, payout-readiness, admin transfer lookup, webhook)
  // but never added by any migration; every Connect path threw on a schema-true DB. Additive
  // nullable + IF NOT EXISTS (no-op where grandfathered), no CHECK → no publish-push trap.
  "147_users_stripe_connect_columns.sql",
  // 148: provider offering linkage (§17) — provider_services.service_offering_type_id FK, the
  // migration-057 mirror. Additive nullable, ON DELETE SET NULL, no CHECK/backfill → no push trap.
  // Closes the earn-trace "creatable but unlinked" gap for the ~96 in-person /earn offerings.
  "148_provider_service_offering_type_fk.sql",
  // 149: F8 launch-market CHECK on ready_made_trips.market (§12 one-wedge-Kyoto) — the write
  // paths validate against shared/launch-markets.ts; this enforces it at the DB. Guarded
  // (refuses on non-Kyoto rows rather than half-applying), idempotent. CHECK migration →
  // column added to the preflight-prod-constraints.cjs manifest (the publish-trap rule).
  "149_ready_made_market_check.sql",
  // 150: users.preferences jsonb (backoffice B6 settings persistence) — additive with default,
  // no CHECK/backfill → no publish-push trap. App layer touches only the `settings` key.
  "150_users_preferences.sql",
  // 151: Product Builder bundle shape (§17, ratified join-table decision) —
  // provider_services.product_shape (additive nullable, no CHECK/DEFAULT) + NEW
  // bundle_components join table (FKs → provider_services; CASCADE on bundle,
  // RESTRICT on component; CHECK/UNIQUE safe — new table, no legacy rows) → no push trap.
  "151_bundle_components.sql",
  // 152: itinerary_items.expert_note (Workstation audit C-1) — additive nullable TEXT,
  // no CHECK/DEFAULT → no push trap. PlanCard already renders it; the builder gains authoring.
  "152_itinerary_items_expert_note.sql",
  // 153: property shape (§17 property rung, ratified Jul 29 2026) — provider_services gains
  // additive nullable pricing_unit ('per_night' marker) + parent_service_id self-FK
  // (RESTRICT; room-child → parent property). No CHECK/DEFAULT → no push trap.
  "153_property_shape.sql",
  // 154: trip-scoped transport legs (§18 L4 "BOTH" — engine proposes, expert confirms, only
  // confirmed legs reach travelers). transport_legs.variant_id DROPs NOT NULL + additive nullable
  // trip_id FK (CASCADE), pickup_point, pickup_time, proposal_status. No cross-column CHECK (app
  // level); the proposal_status CHECK allows NULL so every grandfathered variant leg passes →
  // no publish-push trap. Column registered in the preflight CONSTRAINT_MANIFEST.
  "154_transport_legs_trip_scope.sql",
  // 155: re-assert the UNIQUE partial index on service_bookings.idempotency_key — the DB half
  // of the §15 checkout claim. 096 created it, but it lives only in migration SQL (not in
  // shared/schema.ts), so a push-canonical environment can be missing it while 096 stays
  // stamped — degrading /api/checkout dedup to check-then-insert. Index-only, guarded on
  // pre-existing duplicates (NOTICE + plain index, never a failed boot), idempotent. No
  // column/CHECK/DEFAULT change → no publish-push trap.
  "155_checkout_idempotency_key_unique.sql",
  // 156: create the `refunds` audit table — BOTH refund writers (the charge.refunded webhook
  // and refundServiceBooking, the escrow refund terminal) already INSERT into it, but the
  // table has never existed in ANY environment (to_regclass NULL in prod AND dev), so every
  // real refund moved money in Stripe and then threw on the audit insert. Shape derived from
  // the two writers (readers: none). NEW table → constraints have no legacy rows to violate;
  // and deliberately NO status CHECK / NOT NULL (Stripe's refund.status is an external
  // `string | null`) → no publish-push trap and nothing to add to the preflight manifest.
  "156_refunds_audit_table.sql",
  // 157: give `user_and_expert_contracts` an owner (`traveler_id`/`earner_id`) so its two
  // LIVE ungated readers can be gated — `GET /api/expert/contracts/recent` read `expertId`
  // off the session and never used it (20 most recent contracts platform-wide to any
  // authenticated caller), and `GET /api/contracts/:id` had no check at all. The writer
  // (/api/checkout) creates a row per cart item, so the exposure grows with volume. Backfill
  // is a deterministic join, not a heuristic: `service_bookings.contract_id` already links
  // each contract to the booking carrying both principals. Additive nullable, no CHECK/
  // NOT NULL/DEFAULT → no publish-push trap, nothing for the preflight manifest.
  "157_contract_ownership.sql",
  // 158: retire the dead `service_demand_requests` table deliberately. It was undeclared in
  // shared/schema.ts, so the publish push was going to DROP it regardless (observed verbatim in
  // a push plan) with migration 080 already stamped — i.e. the deploy tool would have made the
  // call silently. Verified 0 rows + 0 FK dependents in BOTH prod and dev, and zero code
  // references; it is redundant against the live service_demand_signals / service_requests.
  // GUARDED: refuses to drop if the table is non-empty when it actually runs.
  "158_retire_service_demand_requests.sql",
  // 159: Trip-Canon Lane 1 (Reconcile) Phase 1a — per-item `routing_status`
  // (in_planning|with_expert|ready_for_checkout|purchased, default in_planning) + the
  // `booking_id` FK → service_bookings ON DELETE SET NULL that the refund/cancel reversal edge
  // resolves through (master brief §5 item 2), + its index. Value set is TS-level
  // (`ROUTING_STATUSES` in shared/schema.ts) with deliberately NO DB CHECK — the pre-109
  // delivery-method posture; a CHECK on a brand-new all-default column buys nothing and creates a
  // publish-push remap trap. Default is set by the explicit ALTER (the Phase 1a gate proves DB
  // default == ORM default via information_schema). Existing rows take the default only — no
  // inferred `purchased` history (scope §4).
  "159_itinerary_routing_state.sql",
  // 160: Trip-Canon Lane 1 (Reconcile) Phase 1b — the cart projection's SOURCE KEY.
  // Additive nullable `cart_items.itinerary_item_id` FK → itinerary_items ON DELETE CASCADE
  // (+ index). W2 makes `cart_items` a single-writer materialized projection of items in
  // `ready_for_checkout`; the projection is not expressible without a key back to the item it
  // projects. NULL = "not a projection" (legacy / guest / direct add) and the sync module never
  // touches those rows — that is the whole compatibility story for the nine Q1 consumers.
  // CASCADE (not SET NULL) because the projection row has no independent existence: an orphaned
  // one would be uncleanable and still chargeable at checkout. No CHECK/DEFAULT/NOT NULL/backfill
  // → no publish-push trap, nothing for the preflight CONSTRAINT_MANIFEST. Column + index are
  // also declared in shared/schema.ts (deploy-push durability rule).
  // ⚠️ Schema addition flagged for decision-maker ratification in the PR — it rides the approved
  // W2 projection design, which did not name the key it requires.
  "160_cart_projection_key.sql",
  // 161: Trip-Canon Lane 6 — trip_contexts re-key. Swaps the PK from user_id-only to a
  // surrogate `id`, adds nullable trip_id (FK -> trips, ON DELETE CASCADE), and re-derives
  // the "one row" invariant via two partial unique indexes (one legacy trip_id-NULL row per
  // user; one row per (user_id, trip_id) once trip-scoped) since a user_id-only PK cannot
  // coexist with more than one row per user. Existing rows survive verbatim — they simply
  // gain a fresh surrogate id and trip_id stays NULL (their pre-migration "legacy" meaning).
  // No CHECK constraint anywhere in this migration; id/trip_id/indexes are also declared in
  // shared/schema.ts (deploy-push durability rule).
  "161_trip_contexts_rekey.sql",
  // 162: data-only re-backfill of migration 129's provider_services centroid
  // coordinate fill, for rows INSERTED AFTER 129 ran (the Kyoto/popular-cities
  // seed scripts set `neighborhood` but never set latitude/longitude/city/
  // location_precision, so those rows stayed born-NULL-coordinate and never
  // got a map pin from the Platform-services pill). Re-runs 129's exact
  // slug-first-then-name centroid match, guarded WHERE latitude IS NULL
  // (idempotent — a re-run is a no-op). NEVER FABRICATES: a row whose
  // neighborhood doesn't resolve stays all-NULL. No schema change (the four
  // columns already exist + are declared in shared/schema.ts since 129); no
  // CHECK constraint → nothing for the preflight CONSTRAINT_MANIFEST, no
  // publish-time push trap. Companion code: the three provider_services
  // seeders that set `neighborhood` (phase-d-kyoto-vendors.seed.ts,
  // phase-4-kyoto-fill.seed.ts, popular-cities-content.seed.ts) now resolve
  // the same centroid at INSERT time via server/seeds/lib/neighborhood-centroid.ts,
  // so future seeded rows are born with coords instead of relying on a future
  // re-backfill migration.
  "162_provider_services_coords_rebackfill.sql",
  // 163: W2-B — widens the migration-133 ready_made_trips_status_check to include 'withdrawn'
  // (drop-and-recreate CHECK pattern, 127_coordination_fee_refunded_status.sql). Backs the new
  // POST /api/expert/ready-made/:id/withdraw endpoint (author retracts a listing from the store;
  // existing purchases unaffected — buyers hold a snapshot clone) and the existing /submit
  // endpoint's widened allowed-from set (draft|rejected|withdrawn -> submitted), so a
  // withdrawn-then-resubmitted listing re-enters the admin queue (D1a: never straight back to
  // 'approved'). A widen never invalidates an existing row → no preflight remap needed.
  "163_ready_made_withdraw_status.sql",
  // 164: QA_PUNCH_LIST W2-A — plan-approval handshake. Three additive nullable columns on
  // trip_expert_advisors: plan_approval_status ('approved'|'changes_requested', NULL = no
  // decision yet), plan_approved_at, plan_review_note. NO DB CHECK — canonical set lives in
  // shared/schema.ts as PLAN_APPROVAL_STATUSES (the pre-109/159 posture), so no publish-push
  // remap trap. No backfill (NULL is honest — the feature has no history yet). Columns are also
  // declared on the tripExpertAdvisors pgTable in shared/schema.ts (deploy-push durability rule).
  // Companion code: POST /api/trips/:id/plan-review (booking-actions.ts) + the server-side
  // expert-direct-edit mode flip on the item create/PATCH/DELETE handlers, gated via
  // server/utils/plan-approval.ts.
  // NUMBERING NOTE: this landed as 163 on this branch; lane W2-B independently claimed 163
  // (163_ready_made_withdraw_status.sql) on its own branch first, so this was renumbered to
  // 164 before push. Registry order (162, 163, 164) reconciles at rebase/merge — W2-B's 163
  // entry is not present on this branch's migration-files.ts.
  "164_plan_approval.sql",
  // 165: QA_PUNCH_LIST W3-C (item 12) — per-item comment threads on the plan. New table
  // `trip_item_comments` (id/trip_id/item_id/author_id/body/created_at), FKs to
  // trips/itinerary_items/users all ON DELETE CASCADE (a comment has no life beyond its
  // trip/item/author). NO CHECK constraint -> nothing for the preflight CONSTRAINT_MANIFEST,
  // no publish-time push trap. Table + indexes also declared on the new tripItemComments
  // pgTable in shared/schema.ts (deploy-push durability rule). Companion code:
  // GET/POST /api/trips/:tripId/items/:itemId/comments (server/routes/booking-actions.ts),
  // gated by the same owner/advisor/author tri-predicate as the rest of this file
  // (isTripOwner, the canonical isTripAdvisor from server/utils/trip-advisor.ts, isTripAuthor
  // — never getTripRole, per CLAUDE.md L10).
  "165_trip_item_comments.sql",
  // 166: QA_PUNCH_LIST item 20 — the content-logistics envelope. Additive nullable only:
  // provider_services.drop_off_point (the one field with no existing home — meetingPoint/
  // pickupAddress cover arrival, nothing covered departure); itinerary_items gains
  // transport_provided/pickup_point/drop_off_point (durationMinutes already existed). NO CHECK,
  // NO DEFAULT, NO backfill (NULL = honest unknown, §13) -> nothing for the preflight
  // CONSTRAINT_MANIFEST, no publish-time push trap. All four columns also declared on the
  // providerServices/itineraryItems pgTables in shared/schema.ts (deploy-push durability rule).
  // Companion code: shared/content-logistics.ts (the envelope type + per-source mappers), the
  // Platform-services/My-services pickers carrying the envelope onto new itinerary items, the
  // item-PATCH pass-through (trips.routes.ts's existing strip-immutable pattern already lets the
  // new fields through — no allow-list change needed), and ServiceForm's new Drop-off point field.
  "166_content_logistics.sql",
  // 166: NOT present on this branch — lane W5-B is concurrently claiming 166 on its own
  // branch. Registry order (165, 166, 167) reconciles at merge; this branch appends 167
  // directly after 165.
  // 167: W5-D dead-code cleanup — retires `activity_comments` (zero client callers of its
  // GET/POST/DELETE endpoints ever existed; the per-item comment system is
  // `trip_item_comments`, migration 165). See 167_drop_activity_comments.sql for the full
  // rationale + the guarded DROP.
  "167_drop_activity_comments.sql",
  // 168: QA_PUNCH_LIST "activity_bookings [DM, re-framed]" / W5-D PR #377 follow-on —
  // archive-then-drop `activity_bookings`. The shared/schema.ts `activityBookings` pgTable
  // declaration existed only to stop the Replit deploy-push from proposing DROP TABLE on a
  // table with zero code consumers, but the table holds ONE real prod row (Segway Paris, user
  // 79cdafd1, a live Stripe PaymentIntent) — so the declaration could not simply be deleted.
  // Decision-maker ratified: archive queryably into a new generic `legacy_archives` table
  // (jsonb row_data, source_table-tagged; declared in shared/schema.ts in the same commit so
  // IT doesn't become the next undeclared-table drop target), then DROP TABLE
  // activity_bookings and remove its now-pointless schema.ts declaration. Guarded + idempotent
  // (skips the copy if already archived; no-ops cleanly on a fresh DB with no such table). See
  // 168_archive_activity_bookings.sql for the full guarded DO block.
  "168_archive_activity_bookings.sql",
  // 169: #877 money-verify-cluster — lets an admin mark a coordination revenue-reversal
  // "Ledger gap" warning (coordination_states.revenue_reversal_missing, migration 128)
  // reviewed instead of it warning forever in the admin concierge panel. Additive nullable
  // revenue_reversal_reviewed_at/_by columns; no CHECK, no backfill. See
  // 169_coordination_revenue_reversal_reviewed.sql for the full rationale.
  "169_coordination_revenue_reversal_reviewed.sql",
  // 170: AI booking copilot verification leg (decision-maker ratified). Additive nullable
  // `affiliate_booking_requests.verification` jsonb — the AI pre-booking verification snapshot
  // (Tavily-extract + LLM-extract, key-gated, §13 never-fabricates). See
  // 170_affiliate_booking_verification.sql for the full rationale; §16 (no affiliateUrl in the
  // snapshot) is enforced in server/services/booking-verification.service.ts, not the DB.
  "170_affiliate_booking_verification.sql",
  // 171: Lane S — item_transition_log (the slip's append-only diary; rulings 11/12/16/18).
  // New table + index, both declared in shared/schema.ts same commit; no CHECK → no push trap.
  // Numbering note (ruling 19): 171 verified free on this branch at merge time; the
  // chain-integrity test is the arbiter if a concurrent lane also claims it.
  "171_item_transition_log.sql",
  // 172: DATA-ONLY fixture purge — the 20 paid_out/NULL-payout_id earnings rows belonging to
  // @example.com seed personas, archive-then-delete via legacy_archives (migration-168 pattern).
  // Decision-maker ratified Aug 2, 2026 after invariant triage. Idempotent; no schema change.
  "172_purge_fixture_paid_out_earnings.sql",
  // 173: Console Realign Lane E5 (R-F, Trip Card delivery: Finalize) — additive nullable
  // `trips.finalized_at` TIMESTAMP. No CHECK, no DEFAULT, no backfill; NOT a revival of the dead
  // `trips.status` (Lane 3 Option B stands) — a narrow rendering-handover signal read only by the
  // primary-surface rule. See 173_trips_finalized_at.sql for the full rationale.
  "173_trips_finalized_at.sql",
  // 174: last hardcoded commission rates → fee_bands (ruling 25 / standing fee-literal follow-up).
  // Seeds experience_cart_checkout (0.30, EXPERIENCE_CART display breakdown) and idempotently
  // re-seeds expert_standard (0.25) so the 75/25 safety net lives in the single source of truth.
  // Behavior-neutral: ON CONFLICT DO NOTHING; no schema change.
  "174_seed_experience_cart_band.sql",
  // 175: one-time legacy 70/30 → 75/25 booking_fee_configs backfill (Task #1036, ruling 32).
  // Moved out of the server/routes.ts startup path, where re-running every boot could
  // clobber a deliberate admin edit back to 70/30. Create-only bootstrap remains in
  // server/services/booking-fee-bootstrap.ts. No schema change.
  "175_backfill_legacy_7030_booking_fee_default.sql",
  // 176: retire the three writerless Amadeus-era cache tables (flight_cache, transfer_cache,
  // safety_cache) — migration-158 precedent (deliberate recorded drop, idempotent IF EXISTS).
  // Their writer died with the Amadeus drop (ruling 34); the last live route reader went in
  // PR #425; the residual dead readers (scheduler no-op refresh loop, admin counters of a
  // permanently-empty table, getCatalogItem transfer branch) are deleted in the same commit,
  // as are the shared/schema.ts declarations (push-authoritative rule). hotel_offer_cache and
  // poi_cache are writerless too but have LIVE readers — kept and flagged, NOT dropped here.
  // See 176_retire_amadeus_flight_transfer_safety_cache.sql for the full per-table audit.
  "176_retire_amadeus_flight_transfer_safety_cache.sql",
  // 177: reconciliation-detection lane — reconciliation_runs + reconciliation_exceptions, the
  // ops-visible output of the daily Stripe-vs-DB drift job now that it scans the CART rail
  // (service_bookings) as well as the legacy one. Append-only exceptions deduped by a UNIQUE
  // dedupe_key; a run row is written for EVERY pass so a clean run is distinguishable from a job
  // that never ran. No CHECK (migration-159/171 posture); both tables + all four indexes declared
  // in shared/schema.ts in the same commit (deploy-push durability rule).
  "177_reconciliation_exceptions.sql",
  // Fee-ledger lane Phase 1A (D0/D1/D2/D3, ruled 2026-08-06). Structure C: the four provider
  // commission bands were VERIFIED already present at the ruled rates (limited .12 / moderate .08 /
  // commercial .06 / premium .04) so none are seeded; this adds only what was absent —
  // traveler_service_fee (0.07, capped $25 via the new fee_bands.max_amount column) and
  // provider_rails (0.08, resolved as min(category band, rails), traveler fee waived) — deactivates
  // beta_flat per D2, drops the "0.75" literal default off provider_services.revenue_share_rate and
  // backfills existing rows to NULL so fee_bands regains rate authority (audit C2/Q9; ruling 32's
  // defeated proof). No CHECK added; max_amount declared in shared/schema.ts in the same commit.
  "178_fee_ledger_bands.sql",
  // Fee-ledger lane Phase 1B: the append-only fee event log (audit C1 — the platform retained $40
  // and recorded $20 on an $80 booking because a two-sided fee was captured in one scalar column).
  // A fee EVENT log, not a general ledger. band_id is NULLABLE with a rate_source discriminator
  // because three override layers sit above the band (Phase 0 §1a), so an entity-override row has
  // no band that explains its rate. Reversals are new rows (reverses_ledger_id); no UPDATE/DELETE
  // path exists in code. New table, so no CHECK-over-legacy-rows publish trap; table + all five
  // indexes declared in shared/schema.ts in the same commit (deploy-push durability rule).
  "179_fee_ledger.sql",
  // Fee-ledger lane, rulings R1 + R2. Every category gets a commission band (mapped BY NAME, since
  // environments carry different category sets), then commission_band_key goes NOT NULL in the SAME
  // migration — backfill first, constraint second, so the constraint cannot be violated by rows
  // already on disk. The resolver stays fail-loud; R1+R2 make the missing-band state unreachable
  // rather than survivable. Categories R1 did not name take `moderate` under R1's own interim
  // principle, recorded as a delta in the migration body and in FOLLOWUPS.md.
  "180_category_band_backfill.sql",
  // D2, ratified Aug 7 2026: itinerary-item provenance. Additive nullable
  // `itinerary_items.origin` TEXT ('ai' | 'traveler' | 'expert', app-enforced, no CHECK —
  // publish-trap avoidance, migration-159/173 posture). No DEFAULT, no backfill — every existing
  // row stays NULL (legacy, ambiguous by construction). Closes the CC-1/T1-1 provenance gap: the
  // generate-itinerary REGENERATE delete now spares `origin = 'traveler'` rows in addition to
  // the pre-existing `suggestedBy = 'expert'` spare, falling back to the old heuristic only for
  // legacy `origin IS NULL` rows. Declared in shared/schema.ts in the same commit.
  "181_itinerary_items_origin.sql",
  // 182: OPTIMIZER_SOURCING_BUILD_SPEC WP-B — optimizer_gap_fills, the append-only ledger of every
  // external fill the optimizer used when no platform (provider_services) listing matched. New
  // table, market-agnostic (distinct from the Kyoto-only content_gap_alerts editorial gauge, which
  // is UPDATE-in-place); no CHECK → no publish-time push trap. Table + both indexes declared in
  // shared/schema.ts in the same commit (deploy-push durability rule). See
  // 182_optimizer_gap_fills.sql for the full rationale.
  "182_optimizer_gap_fills.sql",
  // 183: wires WP-C's dark segmentation engine (proposeSegmentation) into the paid optimize run,
  // recommendation-only (docs/briefs/TRIP_SEGMENTATION_DESIGN.md §5b Phase 1 — no materialization,
  // no trip_segments, no apply action). Additive nullable `itinerary_comparisons
  // .segmentation_proposal` JSONB; no DEFAULT/backfill (existing rows stay NULL — no engine ran
  // for them); no CHECK (recommendation-only payload, nothing money/ownership reads it). Declared
  // in shared/schema.ts in the same commit. See 183_itinerary_comparisons_segmentation_proposal.sql.
  "183_itinerary_comparisons_segmentation_proposal.sql",
  // 184: "Custom…" plan type theme label (decision-maker approved Aug 9 2026). Additive nullable
  // `ready_made_trips.plan_type_custom` VARCHAR(80) — carries free text ONLY when
  // `plan_type = 'custom'` (shared/ready-made-plan-types.ts); the closed `plan_type` column itself
  // never receives free text. No CHECK (migration-159/173/181 posture). Declared in
  // shared/schema.ts in the same commit. See 184_ready_made_plan_type_custom.sql.
  "184_ready_made_plan_type_custom.sql",
  // 185/186: CLAUDE.md §20 (decision-maker ratified Aug 9 2026). 185 promotes DMO extracted
  // places from the extracted_data.places JSON blob to child rows (additive table + idempotent
  // backfill; blob thereafter historical). 186 creates market_geography (DB-backed market
  // water/parks/roads layer for the admin "Add market" flow; no seed — code-literal fallback
  // keeps an empty table behavior-neutral). Both declared in shared/schema.ts (publish-trap).
  "185_dmo_extracted_places.sql",
  "186_market_geography.sql",
  // 187: CLAUDE.md §21 (decision-maker ratified Aug 9 2026). Traveler-facing Expert Notes:
  // itinerary_items.expert_note + trips.expert_traveler_note (additive nullable). DISTINCT from
  // trips.expert_notes (the PRIVATE build notes). Declared in shared/schema.ts (publish-trap).
  "187_expert_notes_two_level.sql",
  // 188: source-map execution (decision-maker directed Aug 9 2026; extends §20a). Additive
  // nullable dmo_extracted_places.enrichment jsonb — open-data facts (Wikidata/OSM), never
  // prose, never overwrites expert ticketing_url. Declared in shared/schema.ts (publish-trap).
  "188_extracted_place_enrichment.sql",
  // 189: schema foundations for the ratified provider back-office wave (decision-maker approved
  // Aug 9 2026). Three parts, none wire enforcement (feature builds land separately): (a)
  // users.vacation_until/vacation_message — account-level away flag, never touches
  // provider_services rows, confirmed bookings unaffected; (b) offering_type_requests — provider
  // "don't see your offering" requests, admin categories page consumes; (c)
  // demand_signal_events — append-only §13 event log, every trending/demand surface reads ONLY
  // these logged events. Also seeds the offering-fallback groundwork: service_categories."Custom
  // / Other".category_key -> 'custom_other' (idempotent, predicate-guarded) and one catch-all
  // service_offering_types row ('custom_other_offering') so the provider picker has a landing
  // option. All declared in shared/schema.ts in the same commit (publish-trap rule).
  "189_provider_backoffice_foundations.sql",
  // 190: CLAUDE.md §06d (decision-maker ratified Aug 9 2026). Reviews — provider public replies:
  // service_reviews.provider_reply/provider_replied_at (additive nullable). ONE public reply by
  // the service owner, write-gated to the listing's owner, rendered traveler-side beside the
  // review, visible to admin review-moderation. Distinct from the pre-existing legacy
  // responseText/responseAt pair, left untouched. Declared in shared/schema.ts (publish-trap).
  "190_service_reviews_provider_reply.sql",
  // 191: dmo_extraction_runs — sweep/ingest run ledger for the admin "Content Ops" page
  // (CLAUDE.md §17 lesson applied by analogy, decision-maker ratified Aug 10 2026). Every
  // YouTube ingestion call and every warmup-sweep boot pass writes ONE append-only row (kind,
  // counts jsonb, created_at) so the page's "last run" line can tell "ran and found nothing"
  // from "never ran". Additive, idempotent, no CHECK. Declared in shared/schema.ts (publish-trap).
  "191_dmo_extraction_runs.sql",
  // 192: service_route_points — ordered route stops for a provider service (CLAUDE.md ruling 22,
  // decision-maker ratified Aug 10 2026). dmo_extracted_places pattern: CASCADE child rows,
  // UNIQUE (service_id, "position"), nullable lat/lng (an unlocated stop is honestly
  // coordinate-less — §13, never guessed). Written only by the owner-gated replace-list
  // endpoint; positions server-derived. Additive, idempotent, no CHECK. Declared in
  // shared/schema.ts (publish-trap).
  "192_service_route_points.sql",
  // 193: short_links.frame — frame-aware short links (D4, decision-maker ratified Aug 10 2026).
  // Additive nullable varchar(20); NULL = untagged/generic link, the historical shape. No CHECK
  // (app-enforced closed allowlist, shared/share-frames.ts, same posture as this table's
  // pre-existing target_type column). Declared in shared/schema.ts (publish-trap).
  "193_short_links_frame.sql",
  // 194: deliverable_downloads — R4/R5 append-only download log for the D3 deliverable rail
  // (docs/DECISIONS.md ruling 58). One row per successful deliverable fetch (booking id, service
  // id, user id, timestamp, protected flag). Log-only — implements no completion/auto-complete
  // behavior (D8 is unruled); it is the download SIGNAL that a future D8 pass would need.
  // Additive, idempotent, no CHECK. Declared in shared/schema.ts (publish-trap).
  "194_deliverable_downloads.sql",
  // 195: provider_services D7 service-logistics capture (docs/DECISIONS.md ruling 62, decision-maker
  // ratified Aug 11 2026, incl. the radius-or-route AMENDMENT). 11 additive nullable columns:
  // transport_provision, pickup_coverage_mode, duration_minutes, buffer_minutes,
  // earliest/latest_start_time, service_timezone, party_size_min/max, change_cutoff_hours,
  // can_anchor. CAPTURE ONLY — no consumer wired. No CHECK (app-enforced vocabularies, the
  // migration-144 posture), no backfill (NULL = never captured, §13). Declared in
  // shared/schema.ts (publish-trap rule).
  "195_service_logistics_capture.sql",
  // 196: provider_services.deliverable_uploaded_at — D8 per-method completion (docs/DECISIONS.md
  // ruling 63, executed by ruling 66). ONE additive nullable timestamp stamped by the deliverable
  // UPLOAD path; it is the "post-delivery" clock the pdf auto-complete timer's UNDOWNLOADED arm
  // measures from (the downloaded arm rides deliverable_downloads, migration 194, and needs no new
  // state). NULL = never recorded → that arm is skipped with a stated reason, never guessed (§13).
  // No backfill, no CHECK. Declared in shared/schema.ts (publish-trap rule).
  "196_deliverable_uploaded_at.sql",
  // 197: service_attestations — D9 onboarding attestations keyed to delivery method + category
  // risk (docs/DECISIONS.md ruling 62's D9 clause, executed by ruling 67). Child rows of
  // provider_services on the service_route_points pattern: ON DELETE CASCADE, UNIQUE
  // (service_id, attestation_key) — that UNIQUE is what makes re-affirming idempotent
  // (INSERT … ON CONFLICT DO NOTHING). affirmed_by is the SESSION user, ON DELETE SET NULL so a
  // deleted account never erases the historical fact. Vocabulary is app-enforced in
  // shared/service-attestations.ts — NO CHECK (migration-144/195 posture, publish-trap
  // avoidance). Additive, idempotent. Declared in shared/schema.ts (publish-trap rule).
  "197_service_attestations.sql",
  // 198: short_links.expires_at — D6 rails attribution (docs/DECISIONS.md ruling 61). ONE additive
  // nullable timestamp; NULL = never expires, so every link already shared behaves identically and
  // nothing is backfilled. It exists because ruling 61's "expired ref → full rate" refusal had
  // nothing to key on — short_links carried no expiry. Enforced ONLY in the rails money decision
  // (rails-attribution.service.ts); GET /r/:code and the S4 analytics attribution are unchanged.
  // No CHECK, no DEFAULT. Declared in shared/schema.ts (publish-trap rule).
  "198_short_link_expires_at.sql",
  // 199: provider_services.pickup_radius_km + delivery_languages — SS-4 + SS-6 (docs/DECISIONS.md
  // ruling 69 disposition 9). TWO additive-nullable columns, no CHECK, no DEFAULT, no backfill.
  // SS-4 splits "how far I collect from" out of `service_radius` (which two wizard labels were
  // both writing) WITHOUT touching the existing value — NULL renders as "not set", never as a
  // copy. SS-6 gives providers a delivery-language field at all, typed to match
  // `local_expert_forms.languages` (jsonb string array); NULL means never captured and must never
  // render as a default "English" (§13). Both declared in shared/schema.ts (publish-trap rule).
  "199_pickup_radius_and_delivery_languages.sql",
  // 200: deposits / partial payments on the cart-checkout rail — Lane 7 (docs/DECISIONS.md ruling
  // 72). Ratified design: MANUAL BALANCE + PROVIDER OPT-IN PER LISTING. Adds deposit CONFIG to
  // provider_services (deposit_enabled/type/percentage/flat_amount — owner listing config, not a
  // §8/§18 fee rate) and the deposit/balance booking state to service_bookings (deposit_amount,
  // deposit_paid, balance_amount, balance_paid, balance_due_at, stripe_deposit_intent_id,
  // stripe_balance_intent_id — mirroring the legacy `bookings` shape additively). All
  // additive-nullable, NO DB CHECK (app-enforced vocab), all DECLARED in shared/schema.ts
  // (publish-trap rule). status='deposit_paid' is a plain varchar value outside every
  // paid-equivalent set — a deposit-only booking releases no earning (D8 fires only from
  // 'confirmed'). Deposits OFF ⇒ checkout byte-identical (§13).
  "200_deposit_partial_payments.sql",
  // 201: service_translations — provider CONTENT translation (docs/DECISIONS.md ruling 60 Phase B
  // / ruling 73; QA_PUNCH_LIST I18N-4). Per-service, per-locale translated free-text content
  // (name/short_description/description/meeting_point) on the service_route_points child-row
  // pattern: ON DELETE CASCADE, UNIQUE (service_id, locale). `status`/`source` are app-enforced
  // varchars (no DB CHECK — migration-144 posture); source='ai_draft' labels a machine draft by
  // construction, never shown to a traveler until a provider approves it (§13). Additive, no
  // CHECK; table + UNIQUE + index DECLARED in shared/schema.ts (publish-trap rule).
  "201_service_translations.sql",
  // 202: per-listing card display options — Catalog+Distribute lane C3 (docs/DECISIONS.md ruling
  // 74/75). TWO additive columns on provider_services: show_price (boolean DEFAULT true — false =>
  // the card shows an honest "Enquire for pricing", never a blank/$0; allowed for ALL services) and
  // booking_mode (varchar, app-enforced bookingModeEnum instant|request|hidden, NO DB CHECK, NULL =
  // unset => derived at read time from service_provider_forms.instant_booking by resolveBookingMode).
  // Both are DISPLAY prefs, NOT money/identity/rate fields — legitimately client-settable, not
  // stripped. Both DECLARED in shared/schema.ts (publish-trap rule); additive, no CHECK.
  "202_service_display_options.sql",
  // 203: completion-mint race guards (task 1091 review; RENUMBERED from 195 during the Aug 12
  // 2026 reconciliation of the replit line into main — my line already owned 195/196; ledger
  // row 80). Partial unique indexes on provider_earnings(source_id) WHERE source_type='booking',
  // expert_earnings(reference_id) WHERE reference_type='service_booking', and
  // platform_revenue(source_id) WHERE source_type='booking_commission' — the DB half of the
  // idempotent completion mint (INSERT ... ON CONFLICT DO NOTHING), so concurrent traveler
  // confirm / auto-complete scheduler / reconciliation callers can never double-mint. Dedupes
  // pre-existing duplicates first (keep paid_out, else earliest). Declared in shared/schema.ts
  // (publish-trap rule) — LOAD-BEARING for mint idempotency.
  "203_completion_mint_unique_guards.sql",
  // 204: expert profile display fields — additive nullable display_name/headline on
  // local_expert_forms so the expert profile editor can persist the public-facing
  // name/tagline it exposes (RENUMBERED from 196 during the Aug 12 2026 reconciliation).
  // Declared in shared/schema.ts (publish-trap).
  "204_expert_profile_display_fields.sql",
  // 205: travel surcharge — provider-chosen mode per listing (DECISIONS.md ruling 81, lane B1,
  // Wave 2). A §14 MONEY lane. Additive columns on provider_services (surcharge_mode DEFAULT 'none',
  // surcharge_flat_amount, surcharge_per_km, surcharge_max_km — owner listing config, NO DB CHECK on
  // the mode enum, publish-trap posture); a child table service_surcharge_tiers (zones mode's ordered
  // rings, service_route_points pattern — ON DELETE CASCADE, UNIQUE (service_id, position)); and
  // cart_items.pickup_location (jsonb) — the traveler's confirmed pickup, the surcharge TRIGGER. The
  // CHARGE is server-derived at checkout (travel-surcharge.service.ts) from the mode + config + that
  // pickup, never off req.body (§14); folded into the line total_amount so §15/§17 reconciliation and
  // re-drive stay correct. All DECLARED in shared/schema.ts (publish-trap rule).
  "205_travel_surcharge.sql",
  // 206: cart_items.party_size — the traveler's confirmed party count, the INPUT the D7 party-size
  // eligibility gate validates against (DECISIONS.md ruling 83, lane T2, Wave 2). Additive-nullable,
  // NO DB CHECK, written owner-gated via PATCH /api/cart/:id and read server-side at checkout (the B1
  // pickup_location pattern) — a booking input, never a money field; NULL ⇒ no party-size gate (§13).
  // Declared in shared/schema.ts (publish-trap rule).
  "206_cart_party_size.sql",
  // 207: service_provider_forms.office_location — the provider's account-level office /
  // place-of-business location (DECISIONS.md ruling 85). jsonb {address,lat,lng}, captured via the
  // reused confirm-gated LocationPointPicker (address OR pin; geocoded through POST /api/geocode;
  // persisted only on Confirm) and written owner-gated via PATCH /api/provider-application through a
  // hand-written zod ALLOWLIST. PURPOSE: pre-fill a NEW listing's meeting pin (overridable per
  // listing) — the office coords are provider-confirmed, so the seed is honest (§13). NULL = "not
  // set" ⇒ no pre-fill; NEVER backfilled with a guessed coordinate. Provider CONFIG, not a
  // money/identity/rate field. Additive-nullable, NO DB CHECK; DECLARED in shared/schema.ts
  // (publish-trap rule). Idempotent.
  "207_provider_office_location.sql",
  // 208: FP-1 provider-console defect fix pack — the DATA half (docs/testing/PROVIDER_BATCH_EXERCISE.md
  // findings A1/B2/B4). DATA ONLY: no columns, no CHECK, no index, no table — nothing for the Replit
  // deploy-push to drop or reject (publish-trap rule), and preflight-prod-constraints is N/A.
  // (1) A1: the "Custom / Other" service_categories row carries category_key='custom_other' — on a
  //     fresh DB migration 189's identical UPDATE ran BEFORE seedCategories() created the row, so the
  //     custom-offering wizard lock rendered "—" and Publish could never enable. The durable fix is in
  //     the seeder; this repairs databases already holding the NULL row (guarded so a UNIQUE
  //     category_key collision can't fail the migration).
  // (2) B2: property/property_room -> 'in_person', bundle -> derived from its components (uniform
  //     method, else 'hybrid') for rows still holding the column DEFAULT 'pdf' — the Workstation
  //     builders never set one, so travelers saw "PDF guide" on guest rooms. Canonical 7 only (§3).
  // (3) B4: provider_services.city from city_neighborhoods, slug match ONLY and ONLY where the slug
  //     resolves to exactly one city (slug is not globally unique — the uniqueness is (city, country,
  //     slug)). No free-text parsing, no fuzzy match, NULL stays NULL (§13).
  "208_fp1_console_defect_data_repairs.sql",
  // 209: notifications.dedupe_key — QA-2's notification-durability fix (DECISIONS.md ledger 96).
  // Nullable varchar + a PARTIAL UNIQUE index (WHERE dedupe_key IS NOT NULL, migration-155/203
  // precedent), keyed `booking:<id>:<event>`. Lets the booking-status canonical writer
  // (storage.updateServiceBookingStatus) insert its accept/cancel notification INSIDE the same
  // transaction as the status flip with ON CONFLICT DO NOTHING — a crash-retry of the same
  // transition inserts zero duplicate rows. Additive, NO CHECK; DECLARED in shared/schema.ts
  // (publish-trap rule).
  "209_notification_dedupe_key.sql",
  // 210: S7 availability model (DECISIONS.md ledger row 102, Wave 3 schema ballot ratified as
  // recommended). Three additive child tables — service_availability_patterns (weekly repeat
  // rule, natural-key UNIQUE service_id+day_of_week+start_time+end_time), service_date_ranges
  // (property/room date-range authoring with nightly_price — S11's future checkout input, never
  // charged from directly), service_availability_blackouts (applies to either shape; S7-Q3: BLOCKS
  // future materialization only, never cancels an existing slot/booking). PLUS the ratified
  // idempotency UNIQUE index (service_id, date, start_time) on the EXISTING vendor_availability_slots
  // table (S7-Q2) — the materializer's ON CONFLICT DO NOTHING upsert target. Defensively verifies
  // no pre-existing duplicates before creating that index; FAILS LOUDLY (RAISE EXCEPTION) rather
  // than silently skipping or dropping rows if any are found. All additive, NO DB CHECK; every new
  // object (three tables + the index) DECLARED in shared/schema.ts in the same commit
  // (publish-trap rule). Preflight: node scripts/preflight-prod-unique-indexes.cjs before publish
  // (docs/RELEASE.md).
  "210_service_availability_model.sql",
  // 211: property builder fields (S8, Gate G2 — docs/briefs/WAVE3_SCHEMA_PROPOSALS.md, ledger
  // row 102). Four additive-nullable columns on provider_services: check_in_time/check_out_time
  // ("HH:MM", the earliest/latestStartTime shape), house_rules (text, property-level only —
  // absolute pin-style inheritance, no per-room override), amenities (jsonb string array, the
  // deliveryLanguages NULL-vs-[] precedent). No DB CHECK, no new table — the property↔room
  // linkage (productShape/pricingUnit/parentServiceId) already shipped in migration 153. All
  // four ride the EXISTING POST/PATCH /api/provider/services + insertProviderServiceSchema — no
  // new endpoint. Registered after 210 (S7) at integration; no dependency on 210's objects.
  "211_property_builder_fields.sql",
  // 212: S9 (Wave 3, Gate G3) session/async fields on provider_services — join_link,
  // response_window_hours, scope_statement (DECISIONS.md ledger row 102, ratifying
  // docs/briefs/WAVE3_SCHEMA_PROPOSALS.md's S9 section). Additive-nullable, NO DB CHECK.
  // LANE-SEQUENCING NOTE: registered directly after 209 in this worktree because the
  // sibling S7/S8 lanes (migrations 210/211) run in parallel worktrees and are not visible
  // here — the integrator resolves final numeric/registry ordering across all three when
  // merging. This migration's own DDL does not depend on 210/211 (a different table, a
  // different ALTER) so registration order among the three is immaterial to correctness.
  "212_session_async_service_fields.sql",
  // 213: S11 stay-booking provenance marker (final Wave 3 lane — DECISIONS.md ledger row 107,
  // ratifying docs/briefs/S11_STAY_BOOKING_PROPOSAL.md in full). ONE additive-nullable column,
  // vendor_availability_slots.materialized_from ('pattern' | 'date_range' | NULL=manual), NO DB
  // CHECK. Extends the ALREADY-LIVE §15 stay claim mechanism (candidate (a) — the ratified
  // PROPERTY rung) with a date-range materializer; builds no second claim machine (§18c).
  "213_stay_booking_provenance.sql",
  // 214: property minimum stay (ruling 112 Q6 — the mock's field set adopted after the Run-2
  // conformance pass graded its absence a P2 BUILD-GAP). ONE additive-nullable integer on
  // provider_services (min_stay_nights), NO DB CHECK, declared in shared/schema.ts same commit.
  "214_property_min_stay.sql",
  // 215: edit-split pending-changes rail (ruling 112 Q8 / CLAUDE.md §23 — the mock's gap #17
  // ratified: an approved listing is never taken down for an edit). TWO additive-nullable
  // columns on provider_services (pending_changes jsonb, edit_review_status varchar), NO DB
  // CHECK, both declared in shared/schema.ts and §19-stripped on every client rail.
  "215_edit_split_pending_changes.sql",
  // 216: listing source language (ruling 115 — a provider can author in their native language;
  // travelers flip the toggle the other way). ONE additive-nullable varchar on provider_services
  // (source_locale, 'en'|'ja' app-enforced, NO DB CHECK), declared in shared/schema.ts same
  // commit. NULL = pre-216 row = English (ruling 60's baked-in assumption made explicit).
  "216_source_locale.sql",
  // 217: DB-backed fallbacks for FX rates + geocode city coordinates. Two new tables
  // (fx_rates, geocode_fallbacks), both seeded with the values the code used to hardcode
  // (/api/exchange-rates literal + the dead FALLBACK_COORDINATES map). Idempotent
  // (IF NOT EXISTS + ON CONFLICT DO NOTHING); declared in shared/schema.ts same commit.
  "217_fx_rates_geocode_fallbacks.sql",
  // 218: missing B-tree indexes on hot query columns (service_bookings, itinerary_items,
  // notifications, provider_services, service_reviews). Pure CREATE INDEX IF NOT EXISTS —
  // no table/column changes. Every index is also declared in shared/schema.ts (deploy-push
  // durability rule) so the publish-time drizzle push never drops them. (Renumbered from
  // 217 during rebase: main already shipped 217_fx_rates_geocode_fallbacks.sql.)
  "218_hot_query_column_indexes.sql",
  // 219: search quality — pg_trgm extension + GIN indexes for the tsvector/trigram search in
  // storage.unifiedSearch (typo tolerance, relevance ranking, "did you mean" suggestions).
  // All idempotent (CREATE EXTENSION/INDEX IF NOT EXISTS), no table/column changes.
  // (Renumbered from 217→218→219 at merge — main's 217 is fx_rates, 218 is hot-query indexes.)
  "219_search_fts_trgm.sql",
  // 220: seed the full currency set the budget converter supports (CAD, CHF, CNY, INR, MXN,
  // BRL, THB). Migration 217 only seeded EUR/GBP/JPY/AUD/SGD; the daily FX refresh is also
  // updated (same commit) to fetch all twelve currencies going forward.
  "220_fx_rates_full_currency_set.sql",
  // 221: unique index on fever_event_cache(event_id) so concurrent cache-miss fetches cannot
  // insert duplicate rows for the same Fever event. Duplicate rows from the pre-index era
  // are removed before the index is created (keep most-recently-updated copy per event_id).
  // Pure DDL + DELETE — no column/table changes. Declared in shared/schema.ts same commit
  // (deploy-push durability rule — drizzle push will not drop it).
  "221_fever_event_cache_unique_event_id.sql",
  // 222: add refreshed_at to travelpayouts_cache. created_at is immutable (set on first insert
  // and not overwritten by onConflictDoUpdate), so it cannot serve as a last-refresh indicator.
  // refreshed_at is stamped on every upsert by shared-cache.service.ts, giving operators an
  // accurate freshness signal via GET /api/admin/travelpayouts-cache/status. No default so
  // pre-migration rows carry NULL (surfaced as "unknown" by the status endpoint).
  "222_travelpayouts_cache_refreshed_at.sql",
  // 223: One-time backfill of bookings_count and total_revenue on provider_services from
  // existing service_bookings rows. The live code keeps these counters in sync for new
  // bookings; this recalculates both fields for any pre-existing bookings that were created
  // before the sync logic was in place. Fully idempotent UPDATE (re-derives from source of
  // truth; safe to re-run). Only updates services that have at least one booking row.
  "223_backfill_service_booking_counters.sql",
  // 224: add notification_email to users. Experts/providers can set a separate
  // business email for booking alert emails; falls back to users.email when NULL.
  // Never touches auth flows. Idempotent (ADD COLUMN IF NOT EXISTS).
  "224_notification_email.sql",
  // 225: add email_booking_alerts boolean (default true) to users. Experts can disable
  // booking-alert emails from Settings → Notifications; the flag is checked at all
  // sendBookingAlertEmail call sites before the email is dispatched.
  "225_email_booking_alerts.sql",
  // 226: retire the `_deprecated_expert_city_queues` table deliberately — following the
  // guarded-drop pattern of migrations 158/167/168. The table was replaced by
  // scoring-based lead routing (expert_requests) in 2026-06; it has zero code references
  // and was absent from shared/schema.ts (making it a silent DROP candidate on every
  // publish). All 10 rows were empty seed records (expert_ids=[], active_requests=0);
  // archived to legacy_archives before dropping. Guard refuses if any live rows are found.
  "226_retire_deprecated_expert_city_queues.sql",
  // 227: D-14 (ledger row 119) — delete chōme (丁目) address-block rows that the admin
  // "Add market" OSM extract dumped into city_neighborhoods (Japanese cities tag every
  // numbered block as place=quarter/neighbourhood; live instance: Osaka's thousands of
  // rows). The extractor now filters them at source (CHOME_BLOCK_PATTERN); this cleans
  // up what's already on disk. Data-only, idempotent, no schema change — no publish trap.
  "227_purge_chome_neighborhood_rows.sql",
  // 228: message safety — user_blocks and message_reports tables. user_blocks fences
  // blocked pairs from messaging each other (enforced on all write paths). message_reports
  // is an append-only moderation queue for admins to action. All idempotent DDL; no
  // column/enum changes; no publish-trap risk (plain varchar status/reason fields, not PG
  // enums). Schema declared in shared/schema.ts same commit.
  "229_message_blocks_reports.sql",
  // Gap #13's last two unbacked rows: the ratified mock draws a "Bring" and an "Access" row and
  // NEITHER had a column, so the flow never asked and nothing could render them (the inverse of
  // row 101's collected-and-never-read class). Both additive-nullable, NO DB CHECK — the
  // 181/195 posture, so no publish-time CHECK trap. Declared in shared/schema.ts.
  "228_service_bring_access_notes.sql",
  // 230: deduplicate travel_pulse_cities rows — two seed paths (seedTrendingCities +
  // seedTravelPulseData) could both insert Tokyo/Japan and Sydney/Australia with different
  // UUIDs. Keeps the best row per (lower(city_name), lower(country)) pair (highest
  // pulse_score; tie-break newest created_at) then adds a unique index so the DB rejects
  // any future duplicate insert.
  "230_dedupe_travel_pulse_cities.sql",
  // 232: Trend + Crowd Engine Phase 1 — schema + config tables (trend_entities,
  // trend_source_configs, trend_signals, trend_scores, market_season_calendars,
  // crowd_index_snapshots, crowd_band_configs). Append-only rule for trend_signals
  // enforced by application convention. All IF NOT EXISTS DDL; no publish-trap risk.
  "232_trend_engine_phase1.sql",
  // 233: Trend Engine Phase 1 close-out — two Leon-approved season gap rows:
  //   kyoto spring_shoulder (04-21 → 06-06, 1.10) covering Golden Week shoulder;
  //   edinburgh autumn_shoulder (09-01 → 10-31, 0.90) post-Festival cooldown.
  "233_trend_engine_phase1_season_gaps.sql",
  // 234: Trend Engine Phase 1 — three residual season gap rows (Leon-approved):
  //   bogota dry_primary end extended 02-28 → 02-29 (leap-year day, same 1.10);
  //   kyoto autumn_shoulder (09-07 → 10-19, 0.90) pre-foliage shoulder;
  //   porto autumn (10-01 → 10-31, 1.00) October fully unassigned.
  // Closes the 366-day leap-year coverage scan to 0 gap_days for all 8 markets.
  "234_trend_engine_phase1_season_gaps2.sql",
  // 235: Trend Engine Phase 2 infrastructure —
  //   (1) health_status / halted_at / halted_reason columns on trend_source_config (Phase 2.1)
  //   (2) UNIQUE idempotency index on trend_signals (entity, source, metric, observed_at)
  //   (3) pre_launch boolean column on trend_signals (R8 calibration exclusion)
  //   (4) trend_entities seed rows for 8 operating markets (pre-confirmed Wikidata QIDs)
  "235_trend_engine_phase2_infra.sql",
  // 236: X API raw_ref null constraint + enable all 8 Phase 2 adapters
  //   (1) DB CHECK constraint chk_x_api_raw_ref_null — second enforcement layer for R9;
  //       rejects any INSERT/UPDATE setting raw_ref non-null on an x_api row
  //   (2) UPDATE trend_source_config SET enabled = true for all 8 adapters
  "236_x_api_raw_ref_constraint_and_enable_adapters.sql",
  // 237: Trend Source Config — last-run health columns (Item C, corrective dispatch 2)
  //   last_run_at, last_run_status, last_run_error, last_run_inserted_rows,
  //   consecutive_failures — enable runner-driven degraded detection.
  //   A source failing ≥2 consecutive runs → health_status = 'degraded'.
  "237_trend_source_config_last_run_health.sql",
  // 238: provider_services.collects_and_drops — pickup intent toggle from the Logistics
  //   step of the service wizard. Boolean default false; additive-nullable posture.
  "238_provider_services_collects_and_drops.sql",
  // 239: provider_services.seating — Capacity-step "Seating" (private|shared), the mock's
  //   second Capacity column. Additive-nullable VARCHAR(16), no DB CHECK (migration-181/195/228
  //   posture); app-enforced shape; NULL = never answered, omitted on the traveler surface (§13).
  "239_provider_services_seating.sql",
  // 240: email_outbox — durable store for transactional emails. Failed rows are retried by the
  //   email-outbox scheduler with exponential backoff (max 5 attempts). Dead rows surfaced on
  //   the admin dashboard. status: pending|sent|failed|dead. See email-outbox.service.ts.
  "240_email_outbox.sql",
  // 241: trips demand capture (R8, lane 2A.3) — additive-nullable origin_market + market_slug,
  //   party-size DE-MASKING (drop the 1/2/0 defaults so unspecified stays NULL), best-effort
  //   market_slug backfill from destination, and idx_trips_market_slug. Additive-nullable + DROP
  //   DEFAULT only, no CHECK (publish-safe). Both columns declared in shared/schema.ts.
  "241_trips_demand_capture_r8.sql",
  // 242: DROP provider_availability (Partner Demand 2C) — confirmed orphan (0 rows, no insert
  //   path, no readers). Its one no-op UPDATE writer on the booking-confirm path was removed and
  //   the schema.ts declaration deleted in the same change (publish-trap). IF EXISTS = push-safe.
  "242_drop_provider_availability.sql",
  // 243: partner_demand_rollup (Partner Demand 2B) — the L6 rollup table. Additive, no CHECK
  //   (publish-safe); declared in shared/schema.ts (table + 2 indexes). Nightly replace-by-date job.
  "243_partner_demand_rollup.sql",
  // 244: platform_revenue_payment_intent_unique — partial unique expression index on
  //   (metadata->>'paymentIntentId') WHERE not null/not empty. Dedupes concurrent Stripe
  //   payment_intent.succeeded duplicates at the DB level. Includes a safe DELETE for any
  //   pre-existing PI-keyed duplicates (keeps oldest row). Additive + IF NOT EXISTS = push-safe.
  "244_platform_revenue_payment_intent_unique.sql",
  // 245: demand_onepager_approvals (Partner Demand Phase 4 R32) — admin one-pager approval decisions.
  //   Persists only the approval (PDF regenerated deterministically on demand, no blob). Additive, no
  //   CHECK (publish-safe); declared in shared/schema.ts (table + UNIQUE market_slug).
  "245_demand_onepager_approvals.sql",
  // 246: dmo_raw_content.inventory_class (Operation Trailhead T4, R-T1-e) — inventory class on the
  //   scraped-stub PARENT row. 'external' for all scraped content; enum admits 'provider'|'affiliate'
  //   for a later resolution-waterfall re-class. Additive-nullable-with-default, no CHECK
  //   (app-enforced via shared/discover-stub.ts, publish-safe); declared in shared/schema.ts.
  //   Backfills existing rows to 'external'.
  "246_dmo_raw_content_inventory_class.sql",
  // 247: Operation Trailhead T3 (R-T3-a/-b/-c) resolution waterfall — adds resolution_class /
  //   resolution_subclass / resolution_ref / match_confidence / resolved_at to dmo_raw_content (the
  //   pass's stored state, distinct from T4's inventory_class) and the append-only resolution_events
  //   audit log. Additive-nullable, no CHECK (app-enforced via shared/trailhead-resolution.ts,
  //   publish-safe); all declared in shared/schema.ts. Born state external/NULL = behavior-neutral on
  //   apply. Idempotent (IF NOT EXISTS throughout).
  "247_trailhead_t3_resolution_waterfall.sql",
  // 248: Publish compatibility for travel_pulse_cities. Production retains historical
  // normalized city/country duplicates and Publish cannot apply migration 230's expression
  // UNIQUE index without a production data mutation. Drop the dev-only conflicting index;
  // normalized lookup writers remain the duplicate-prevention authority until production data
  // is cleaned through an approved path. Idempotent (DROP INDEX IF EXISTS).
  "248_drop_travel_pulse_cities_unique_index.sql",
  // 249: Restores city/country uniqueness after the approved production
  // reconciliation operation. Run that operation before publishing this migration.
  "249_restore_travel_pulse_cities_unique_index.sql",
  // 250: Defers migration 249's TravelPulse city/country UNIQUE index. Publish cannot
  // reconcile retained production duplicates before applying schema DDL, so keep the
  // development schema index-free until an approved production data operation is complete.
  // Idempotent (DROP INDEX IF EXISTS).
  "250_defer_travel_pulse_cities_unique_index.sql",
  // 251: Pickup-route stops are separate from an experience's ordered itinerary stops so
  // providers can describe collection points without relabeling places the service visits.
  "251_service_pickup_route_points.sql",
  // 252: Concierge revision entitlement on ready_made_purchases — every purchase includes one
  // consultation + one revision from the selling expert. Additive-nullable (revision_status /
  // revision_request_note / revision_requested_at), app-enforced vocabulary, no CHECK
  // (publish-trap rule); all declared in shared/schema.ts. Behavior-neutral on apply.
  "252_concierge_revision_entitlement.sql",
  // 253: Concierge dispute columns on ready_made_purchases — buyer concern → admin review
  // (refund = escape hatch). Additive-nullable (dispute_status / dispute_reason / disputed_at /
  // dispute_resolved_at / dispute_resolved_by), app-enforced vocabulary, no CHECK (publish-trap
  // rule); all declared in shared/schema.ts. Behavior-neutral on apply.
  "253_concierge_dispute.sql",
  // 254: Creation provenance on provider_services — created_via / source_ref (which rail created
  // a listing). Additive-nullable, app-enforced vocabulary, no CHECK (publish-trap rule); declared
  // in shared/schema.ts. No backfill — NULL = honest unknown. Behavior-neutral on apply.
  "254_service_creation_provenance.sql",
  // 255: DMO grounding link on itinerary_items — dmo_extracted_place_id (soft ref, additive-nullable,
  // no CHECK). Set by the build-time slip-grounding resolver; declared in shared/schema.ts.
  "255_itinerary_item_dmo_grounding.sql",
  // 256: affiliate grounding link on itinerary_items — affiliate_product_id (real FK to
  // affiliate_products, ON DELETE SET NULL; additive-nullable, no CHECK). Set by the build-time
  // slip resolver (rung 02: catalog → affiliate → DMO); declared in shared/schema.ts.
  "256_itinerary_item_affiliate_grounding.sql",
  "257_itinerary_variant_anchor.sql",
  // 258: pricing foundation reconciliation (ledger 2026-08-27-plans-reconcile). Establishes
  // the plans baseline on a clean database, reconciles pre-existing plan rows, widens fee-band
  // value types, and inserts missing shared pricing rows without rewriting existing values.
  "258_plans_reconcile.sql",
  // 259: production recorded the original fee-band seed but is missing all four provider
  // commission bands. Insert only absent ratified rows; existing admin configuration wins.
  "259_provider_fee_bands_reconcile.sql",
  // 260: Plus occasions (ledger 2026-08-27-plus-is-delivery). Additive schema only —
  // users.home_city; plan_memberships (the one user-level entitlement record, read by this
  // lane's delivery gate and populated later by the checkout lane); occasions; and the
  // occasion_drafts idempotency ledger (CLAIM → generate → PROMOTE). No DB CHECK / no NOT NULL
  // on existing rows / no default backfill → no publish-time push trap. All declared in
  // shared/schema.ts (publish-trap rule).
  "260_plus_occasions.sql",
  // 261: additive-nullable service_provider_forms.city (intake-fixes C4; renumbered from 260
  // after #605 claimed it) — the discrete city the provider intake already collects; read by
  // the storefront's resolveEarnerLocation provider fallback. Declared in shared/schema.ts
  // (deploy-push rule); no CHECK, no backfill.
  "261_service_provider_forms_city.sql",
  // 262 — Trip Pass per-trip entitlement (ruling 2026-08-29-trip-pass): trip_entitlements
  // with one-active-per-trip + one-per-PaymentIntent partial unique indexes, BOTH declared
  // in shared/schema.ts (deploy-push durability rule). Additive, no CHECK, no backfill.
  "262_trip_entitlements.sql",
  // 263: additive-nullable gem-promotion candidate columns on local_knowledge_nuggets
  // (2026-08-29-replit-gem-audit ruling 4). Declared in shared/schema.ts (deploy-push
  // rule); no CHECK (app-enforced vocabulary), no backfill; §19 server-authored only.
  // Renumbered from 262 during merge with main — 262 was claimed by 262_trip_entitlements.sql.
  "263_nugget_gem_promotion.sql",
  // 264: trip_entitlements.source (ledger 2026-08-29-trip-pass-provenance), mirroring
  // plan_memberships.source ('stripe' | 'manual' | 'beta'). Additive, DEFAULT 'stripe' —
  // no CHECK (publish-trap rule; vocabulary enforced by grantTripPass, service-layer).
  // Backfills every pre-existing row to 'stripe' (correct: the only writer before this
  // lane was the Stripe-verified confirm path). Declared in shared/schema.ts.
  "264_trip_entitlement_source.sql",
  // 265: creator provenance on vendors — server-authored created_by_id from the authenticated
  // session. Additive-nullable with no backfill; NULL means legacy origin is unknown.
  // Renumbered from 264 during merge with main — 264 was claimed by
  // 264_trip_entitlement_source.sql.
  "265_vendor_creation_provenance.sql",
  // 266: schema.ts-vs-migration-chain drift fix for upsell_expert_endorsements — the
  // inverse publish-trap. 052_phase5_expert_endorsements.sql (folded into baseline 000)
  // created an EARLIER design of this table; shared/schema.ts was later redesigned to
  // scope/trip_id/neighborhood_id/offering_id/category_key (+ an expert_id -> users FK)
  // but no migration ever carried that redesign — so a migration-built DB (CI, fresh
  // dev) lacks these, while a Replit deploy-push DB (schema.ts-canonical) likely has
  // them. Additive/idempotent; matches schema.ts's declared nullability exactly. See the
  // migration file's header for the safety argument on adding NOT NULL columns with no
  // default, and for the separate (unfixed here, needs decision-maker sign-off) missing
  // partial-unique-index gap this investigation also surfaced.
  "266_upsell_endorsements_schema_drift.sql",
  // 267: persistent Google geocode cache for optimizer-created activities. Additive table +
  // unique provider/query-hash index, both declared in shared/schema.ts; status vocabulary is
  // app-enforced with no CHECK. Successful and negative results have bounded TTLs.
  "267_optimizer_geocode_cache.sql",
  // 268: one current provider application per user. Rejected/deleted/deactivated rows remain
  // review/account history; only duplicate current rows are removed before the partial unique
  // index is installed. The index is also declared in shared/schema.ts for publish durability.
  "268_provider_application_current_unique.sql",
  // 269: trip_finals — the versioned, immutable plan snapshot written at "Make final" (Trip Card
  // rebuild Phase 1, ledger 2026-08-31-two-surfaces-one-handoff). Additive table + UNIQUE
  // (trip_id, version), both declared in shared/schema.ts for publish durability; no CHECK. The
  // finalizeTrip service is the sole writer; snapshots are append-only history.
  "269_trip_finals.sql",
  // Landing v2.5 Lane 2 (Moments): additive trips.moment_key (fine occasion identity, ruling
  // 2026-09-01-moment-key) + landing_moment_events attribution table (ruling
  // 2026-09-01-landing-moments). Both declared in shared/schema.ts for publish durability; no
  // CHECK. moment_key never drives fees/templates; the events table mirrors upsell_impressions'
  // session posture (guest_session_id + nullable user_id, no PII).
  "270_landing_moments.sql",
  // 271: expert field-knowledge claims v1 (#698, merged first). SUPERSEDED by 272 — its claim table
  // and evidence tables were empty when 272 landed; 272 drops them and creates the v2 shapes. Kept
  // in the chain because it is already recorded in every environment's ledger; its one surviving
  // piece is nugget_photos (ported with its consent_at read invariant).
  "271_expert_neighborhood_claims.sql",
  // 272: expert field knowledge v2 Phase 1 — TRANSFORMS the 271 v1 state (drops the empty v1
  // claim/evidence tables + v1 claim_id columns, refusing loudly if any hold rows) and creates v2: — expert_neighborhood_claims + its append-only diary,
  // the typed evidence tables (P1 depth columns on local_knowledge_nuggets, mini_slip_templates,
  // claim_contingencies, access_claims), the evidence_thresholds config (seeded, companion §3),
  // additive claim_id/verified_at/ratified_by on expert_neighborhoods, city_neighborhoods.
  // default_daypart, local_expert_forms.no_neighborhoods_available_at, and the one-writer
  // BEFORE INSERT trigger on expert_neighborhoods. No CHECK; everything it leaves behind is declared
  // in shared/schema.ts so the deploy push and the chain agree (ledger
  // 2026-09-02-field-knowledge-v2-canonical).
  "272_expert_neighborhood_claims.sql",
  // 273: job_heartbeats (renumbered from 271 on the main-merge: main landed
  // 271_expert_neighborhood_claims first; independent additive migrations, order carries no behavior)
  // — job_heartbeats — one row per internal job name, upserted by runJob on a real success
  // (never on a skip). The health endpoint iterates the CADENCE ROSTER and left-joins this table,
  // so a job that has NEVER succeeded is reported `never_succeeded` rather than being absent —
  // absence-compared-to-absence is the failure this whole lane exists to close. Additive, no
  // CHECK; table + index declared in shared/schema.ts for publish durability.
  "273_job_heartbeats.sql",
  // Ruling 2026-09-02-traveler-fee-applies-everywhere (BLOCKER 1, cond 1): adds the `fee_waiver`
  // fee_type so Trip-Pass/rails suppression is a two-row net-zero event (traveler_service_fee +X,
  // fee_waiver -X tagged covered_by) WITHOUT relaxing the migration-179 amount<>0 CHECK. Additive
  // CHECK swap only (no table/index touched) → no publish-push trap; FEE_LEDGER_TYPES kept in sync.
  // RENUMBERED 271→272→273→274: main landed 271 (#698), 272 (#699) and 273_job_heartbeats (#702) first (each merge bumped this
  // to 272), then #699 (expert-field-knowledge v2) claimed 272 for its own migration, so this cedes
  // to 273. All three are independent additive migrations — the order between them carries no behavior.
  "274_fee_ledger_fee_waiver_type.sql",
  // Ledger 2026-09-03-slip-convergence: `itinerary_items.slot_id` / `check_in` / `check_out` —
  // the traveler's BOOKING INPUTS move upstream onto the plan item, so the three surfaces that
  // wrote straight to /api/cart (service-detail, experience-template, add-to-experience-dialog)
  // can post to the itinerary rail instead and still carry a picked slot / a stay's night range.
  // The cart row is then rebuilt by `syncItemProjection`, which makes the dates SERVER-derived
  // (§14 tightening) instead of client-supplied. Additive nullable, no CHECK; all three declared
  // in shared/schema.ts for publish durability.
  "275_itinerary_item_booking_inputs.sql",
  // Ledger 2026-09-03-occasion-switches (CLAUDE.md Locked Decision 28): the six SWITCH columns on
  // `experience_types` — default_stops / default_duration / default_schedule / default_guests /
  // vocabulary / default_visibility. An occasion is a ROW carrying defaults, not a class: stops, an
  // internal schedule and a guest list are independent capabilities any occasion can need in any
  // combination, which a three-class model cannot express. Additive nullable, NO DEFAULT and NO
  // CHECK (publish-trap posture, 181/195/273 precedent — the value sets are app-enforced); NULL
  // means "not decided", which readers render as the plain-trip shape and say so (§13). All six
  // declared in shared/schema.ts so the deploy push cannot drop them.
  "276_experience_type_switches.sql",
  // Ledger 2026-09-03-item-event-link (CLAUDE.md entry 29): `itinerary_items.user_experience_id` —
  // the item→EVENT link. A plan is one `trips` row; an event inside it is one `user_experiences`
  // row already bound by the pre-existing nullable `user_experiences.trip_id`, so no new event
  // table is created. Additive nullable, NO CHECK, FK ON DELETE SET NULL (deleting an event must
  // never delete the items under it — they fall back to the plan's ONE implicit event, which is
  // what NULL means here), plus idx_itinerary_items_user_experience_id. Column AND index declared
  // in shared/schema.ts for publish durability.
  "277_itinerary_item_event_link.sql",
  // Ledger 2026-09-04-taxonomy-reconcile: DATA-ONLY repair of the orphan-category defect. Ten
  // "experience bundle" service_categories rows (services-wedding, services-corporate, …) were
  // boot-seeded with NO `category_key`, which every offering-driven reader joins on, while their
  // slugs already served as BUNDLE keys in shared/constants/providerCategories.ts — a dead taxonomy
  // that looked live. The seeders are the durable fix (the ten rows are retired from
  // server/seed-categories.ts; the Kyoto vendor map now points at migration-034 categories that
  // carry a key). This migration repoints the four ALREADY-SEEDED Kyoto services that pointed at
  // two of the orphans, scoped to the seed's own vendor emails, and corrects the Entertainment
  // description to name the DJ/band offering its own catalog has carried since migration 038.
  // NO schema change, no column, no CHECK, no index — nothing the deploy push can enforce or drop.
  // Nothing is deleted or deactivated: provider_services.category_id is ON DELETE SET NULL, so a
  // delete would strand listings, and getServiceCategories() does not filter is_active. Every
  // statement is predicate-guarded and idempotent.
  "278_taxonomy_reconcile_orphan_categories.sql",
  // Ledger 2026-09-04-plan-mint (CLAUDE.md entry 30): `trips.timezone` — the ONE IANA zone a
  // plan's wall-clock item times are read in. Until now no trip carried a zone at all, so the
  // .ics export emitted DTSTART/DTEND with no TZID and no `Z` — RFC 5545 floating time, rendered
  // in each READER's own zone (a 16:00 ceremony in Tuscany showed as 16:00 in Sydney). Additive
  // nullable, NO DEFAULT and NO CHECK (publish-trap posture, 181/195/273/275/276/277 precedent —
  // the IANA value set is app-enforced), no backfill: NULL means NOT CAPTURED and readers keep
  // today's floating output rather than guessing UTC (§13). `itinerary_items.start_time`/`end_time`
  // stay wall-clock varchars and are never converted. Declared in shared/schema.ts so the deploy
  // push cannot drop it; server-derived from the destination (§14), never client-settable.
  "279_trips_timezone.sql",
  // `experience_types.roles_needed` — the disciplines an occasion typically hires, as
  // `service_categories.category_key` values (ledger `2026-09-04-roles-needed`, CLAUDE.md 31).
  // Additive text[], nullable, no DEFAULT and no CHECK (publish-trap posture); declared in
  // shared/schema.ts so the deploy push cannot drop it.
  "280_experience_type_roles_needed.sql",
  // `trip_destinations` — a plan's ORDERED stops (ledger `2026-09-04-stops-and-event-time`,
  // CLAUDE.md Locked Decision 34). Child rows of `trips` on the service_route_points/
  // dmo_extracted_places pattern: ON DELETE CASCADE, UNIQUE (trip_id, "position"), positions
  // server-derived from array order. `trips.destination` STAYS and is the position-0 MIRROR,
  // written by the one writer through `storage.updateTrip` so market_slug/timezone re-derive.
  // lat/lng nullable — an unlocated stop stays flagged and is never guessed onto a map (§13).
  // No CHECK (publish-trap posture) and no backfill: no rows = NOT CAPTURED, and readers fall
  // back to `trips.destination`. Table + UNIQUE + index are declared in shared/schema.ts so the
  // deploy push cannot drop them.
  "281_trip_destinations.sql",
  // `user_experiences.start_time` — an EVENT's own wall-clock "HH:MM", read in `trips.timezone`
  // and never converted (ledger `2026-09-04-stops-and-event-time`, CLAUDE.md Locked Decision 35).
  // NOT the plan's main moment, which stays a `temporal_anchors` row. Additive nullable
  // varchar(5), NO DEFAULT and NO CHECK (publish-trap posture — the format is app-enforced by the
  // pick-based allowlist the POST/PATCH already share). NULL = not set and is never rendered as
  // midnight or "all day" (§13). Declared in shared/schema.ts.
  "282_user_experiences_start_time.sql",
  // Ledger `2026-09-04-earn-planner-roles` (CLAUDE.md Locked Decision 36): the six PLANNER rows
  // in `expert_offering_types`, in the EXISTING `coordination` tier. The /earn Event Planner
  // card's planner door FKs into this table (migration 107) and the table held no planner rows,
  // so every key that door carried was clamped to NULL by `storage.createLocalExpertForm`.
  // NO new service_tier — that column carries a DB CHECK and a sixth value would be the
  // publish-time push failure the Coordination Prevention rules warn about. Data-only, idempotent
  // (ON CONFLICT DO NOTHING), no schema change and therefore no publish trap.
  // NOTE: registered LAST. Another lane is landing 281/282 concurrently; registry order is
  // authoritative, and this row must stay after whatever they add.
  "283_expert_planner_offering_types.sql",
  // Ledger `2026-09-04-step4-variants-fields` (CLAUDE.md Locked Decision 38): the two Step4Variants
  // questions the occasion's own switches ask and nothing could hold —
  // `trips.budget_approver_name`/`budget_approver_email` (attendee-vocabulary occasions) and
  // `trips.accessibility_note` (guest-list occasions). Additive nullable, NO DEFAULT and NO CHECK
  // (publish-trap posture), no backfill; all three declared in `shared/schema.ts` per the
  // deploy-push durability rule. NULL = never asked ⇒ the row is OMITTED everywhere (§13), never
  // rendered as "no needs" or "no approver". Deliberately NOT
  // `trip_participants.accessibility_needs` — a participant's own answer is a different fact.
  // NOTE ON ORDER: another lane is landing 285/286 concurrently. Registry order is authoritative
  // and this row goes BEFORE theirs; the landing agent orders the registry.
  "284_trip_party_fields.sql",
  // Ledger `2026-09-04-venue-category`: `venue`, the 21st discipline in the service-category
  // taxonomy, plus its two `service_offering_types` rows. Migration 034 stops being "the sole
  // taxonomy authority" here — the authority becomes the committed REGISTRY in
  // `scripts/lib/taxonomy-registry.cjs`, which both reachability guards and
  // `shared/__tests__/roles-needed.test.ts` read. Data-only, idempotent (ON CONFLICT DO NOTHING),
  // no ALTER and no CHECK, so there is no publish-time push trap.
  // NOTE: registered LAST. Another lane is landing 284 concurrently — it is NOT on this branch at
  // authoring time; registry order is authoritative, so 284 belongs before these two.
  "285_venue_service_category.sql",
  // Ledger `2026-09-04-retire-dead-plan-columns`: drops `trips.event_details` (zero readers, zero
  // writers), whose declaration is removed from `shared/schema.ts` in the same commit so the
  // deploy push cannot re-add what this drops. `DROP COLUMN IF EXISTS` only — no CHECK is touched,
  // so `preflight-prod-constraints.cjs` is unaffected. `trip_participants.mandatory_event_ids` /
  // `optional_event_ids` are deliberately NOT dropped: they still have a live writer (see the
  // migration's header).
  "286_retire_dead_plan_columns.sql",
  // Ledger `2026-09-05-user-id-is-internal` (CLAUDE.md Locked Decision 40): `conversation_contexts`
  // — one additive table recording WHAT a messaging thread is about (storefront handle / service /
  // booking), so pre-service and post-service traffic are distinguishable. `context_kind` is
  // app-enforced with NO DB CHECK (publish-trap posture), the table + UNIQUE + index are declared
  // in `shared/schema.ts` in the same commit (deploy-push durability rule), and there is NO
  // backfill: a thread with no rows here is an older thread with no recorded context (§13).
  "287_conversation_contexts.sql",
  // Ledger `2026-09-05-affiliate-subid-live` (MONEY_MAP F-5 live): three additive nullable FK
  // columns carrying AFFILIATE ATTRIBUTION — `affiliate_clicks.booking_request_id` and
  // `affiliate_earnings.booking_request_id` / `.trip_id`. All three ON DELETE SET NULL, NO CHECK
  // (publish-trap posture), declared in `shared/schema.ts` in the same commit (deploy-push
  // durability rule), and NO backfill: NULL is the honest "never stamped / never token-matched".
  // Attribution only — no amount, rate, payout or status is touched anywhere in this lane.
  "288_affiliate_attribution_links.sql",
  // Ledger `2026-09-06-category-key-repair` (CLAUDE.md Locked Decision 31): REPAIR of migration
  // 034 on databases that ran its PRE-UPSERT form. 034's original shape was UPDATE-WHERE-slug for
  // 15 legacy rows plus INSERT for 9 new ones and assigned nothing where slugs did not match; it
  // was later repaired to an UPSERT, but a stamped migration never re-runs, so production still
  // carries the pre-repair outcome (25 of 27 `service_categories` rows with a NULL `category_key`,
  // no row at all behind `florist`/`caterer`/`officiant`). 289 assigns EXACTLY 034's 24 keys —
  // never `venue` (285's) and never a new key — matching by slug, then by lower-cased name, then
  // INSERTing only what neither identifier finds. DATA ONLY: no ALTER, no CHECK, no index, no
  // DEFAULT change, so `preflight-prod-constraints.cjs` is unaffected and the deploy push has
  // nothing to fail on. Registered as a REPAIR in `scripts/lib/taxonomy-registry.cjs`
  // (`TAXONOMY_REPAIRS`), which is what keeps it from reading as a second claim on 034's keys.
  "289_reconcile_service_category_keys.sql",
  // Ledger `2026-09-08-conversation-trip-id` (CLAUDE.md Locked Decision 45 (1); Console & AI
  // Concierge brief lane L15): `conversations.trip_id` — one additive NULLABLE FK
  // (`ON DELETE SET NULL`) plus its index, so an AI thread can belong to a plan. NO CHECK and NO
  // DEFAULT (publish-trap posture), and NO backfill: NULL is the honest "belongs to no plan", which
  // is the ordinary pre-mint case (§13). Column AND index are declared in `shared/models/chat.ts`
  // (which `shared/schema.ts` re-exports) in the same commit — the deploy-push durability rule.
  "290_conversations_trip_id.sql",
  // Ledger `2026-09-12-offering-contract-snapshot` (lane OC-B1 of the offering-commerce plan;
  // §14.1 of the contract design): `service_bookings.offering_contract_snapshot` — ONE additive
  // NULLABLE jsonb column recording the behaviour-changing terms a traveler committed under, so
  // OC-D1/D2/D3 branch on what was true THEN rather than on a listing that has since changed.
  // NO DEFAULT and NO CHECK (publish-trap posture — the vocabularies inside the jsonb are
  // app-enforced), declared in `shared/schema.ts` in the same commit (deploy-push durability rule),
  // and NO backfill: NULL is the honest "never snapshotted" for every row committed before the
  // lane. Nothing reads it to make a decision — B1 records, B2 decides — so no checkout behaviour,
  // idempotency key or claim transition moves.
  "291_service_bookings_offering_contract_snapshot.sql",
  // Ledger `2026-09-12-listing-names-its-expert-offering` (punchlist D-13 answered, V-12 closed;
  // CLAUDE.md Locked Decision 4 and the FAQ): `provider_services.expert_offering_type_key` — the
  // THIRD FK of migration 107's shape, → `expert_offering_types(offering_type_key)`,
  // ON DELETE SET NULL, so a LISTING can name its own expert offering instead of the platform
  // inferring it from the owner's account role. Additive NULLABLE, NO DEFAULT and NO CHECK (the
  // publish-trap posture — the FK IS the value-set constraint, deliberately), declared in
  // `shared/schema.ts` in the same commit (deploy-push durability rule), no index (nothing reads
  // it by value), and NO backfill: an existing expert listing stays unclassified, which is true,
  // rather than assigned a key nobody chose (§13). Not a merge of the two catalogs and not a new
  // service table — one pointer, aimed at exactly one catalog.
  "292_provider_services_expert_offering_type_key.sql",
  // Ledger `2026-09-12-offering-key-is-canonical` (lane 1 of two). DATA ONLY — one guarded UPDATE
  // copying `expert_offering_type_id`'s answer onto `expert_offering_type_key` by joining
  // `expert_offering_types` on its id, so the KEY (which the offering catalogs are read by) can
  // answer for every row the legacy uuid can. Sanctioned by the ruling and NOT the backfill D-13
  // forbids: it invents no offering, it copies losslessly an answer the seller already gave.
  // Guarded by `expert_offering_type_key IS NULL` (a hand-set key is never clobbered), idempotent,
  // no ALTER/CHECK/DROP (so no `preflight-prod-constraints.cjs` manifest entry). The DROP of the
  // legacy column is LANE 2 and deliberately does not ride this deploy — a drop is unrecoverable
  // and a stamped migration never re-runs.
  "293_backfill_provider_services_expert_offering_type_key.sql",
  // Ledger `2026-09-12-readymade-earning-retry` (punchlist V-3b; CLAUDE.md §15/§15c): the
  // migration-203 completion-mint guard, one `reference_type` over — a PARTIAL unique index on
  // `expert_earnings (reference_id) WHERE reference_type = 'ready_made_purchase' AND amount >= 0`.
  // It is what makes the ready-made author credit safe to RETRY, which is the code half of the
  // same lane: a fulfilment interrupted after the atomic `paid → cloned` claim and before the
  // insert left a delivered purchase with no author earning and no way back. PARTIAL is
  // load-bearing — `expert_earnings` is written by five other rails and several legitimately
  // repeat a `reference_id`. Index-only, no ALTER/CHECK/DEFAULT (so no
  // `preflight-prod-constraints.cjs` manifest entry), deduped first on 203's preference order,
  // and DECLARED in `shared/schema.ts` in the same commit (deploy-push durability rule).
  "294_ready_made_sale_earning_uniq.sql",
  // Ruling 2026-09-15, punchlist **D-16** (b)/(c); ledger `2026-09-15-d16-plan-holds-venues-and-content`.
  // A plan item may now name the traveler's OWN venue (`custom_venue_id`, FK → `custom_venues`
  // ON DELETE SET NULL) or the Discover CONTENT it came from (`content_type`/`content_id`,
  // mirroring `cart_items`' own two columns; soft reference, no FK — the content lives across
  // several tables). Additive-nullable, NO CHECK and NO DEFAULT (so no
  // `preflight-prod-constraints.cjs` manifest entry), no backfill. Columns AND the index are
  // DECLARED in `shared/schema.ts` in the same commit (deploy-push durability rule). They are
  // stamped server-side by the ONE projection module and OMITTED from
  // `insertItineraryItemSchema` with no pick-based re-admission (§19).
  "295_itinerary_items_venue_and_content_links.sql",
  // Ledger `2026-09-15-offering-key-id-drop` (lane 2 of two; lane 1 was
  // `2026-09-12-offering-key-is-canonical`, migration 293). DROPs the legacy
  // `provider_services.expert_offering_type_id` — the migration-057 uuid FK that named the same
  // offering as `expert_offering_type_key` (migration 292), which the ruling made CANONICAL
  // because the offering catalogs are read BY KEY. Two columns for one fact is the
  // derivation-drift class §18 rule 1 names. DDL only, and only this column's own objects (its
  // partial index and its FK constraint, named explicitly); every statement is `IF EXISTS`, so a
  // second run and a database that never carried the column are both no-ops. No CHECK added or
  // changed, so `preflight-prod-constraints.cjs` needs no manifest entry. The declaration leaves
  // `shared/schema.ts` in the same commit — that is what makes the deploy push remove the column,
  // and a surviving declaration would have the push re-add it. HELD BEHIND A PRODUCTION READ:
  // `scripts/preview-offering-key-id-drop.cjs` must return ZERO rows carrying the uuid and no key
  // (docs/RELEASE.md step 3) — a drop is unrecoverable and a stamped migration never re-runs.
  "296_drop_provider_services_expert_offering_type_id.sql",
  // Ledger `2026-09-15-d18-announced-marker` (punchlist D-18 = option A). `ready_made_purchases`
  // gains `notified_at` — additive nullable timestamp, NO DEFAULT, NO CHECK, no backfill, declared
  // in `shared/schema.ts` in the same commit (deploy-push durability rule). It records that the
  // buyer's delivery announcement (ledger `2026-09-14-readymade-notifications`'s bell row + email)
  // EXISTS. NULL = never announced,
  // which is the only reading every legacy row can bear (§13 — a `now()` default would claim an
  // announcement nobody made). Stamped by the ONE shared notifier through an atomic conditional
  // (`WHERE notified_at IS NULL`); §17's drift job DETECTS a delivered-but-unannounced purchase
  // and hands it back to that same notifier — recovery arriving late, never a second sender, and
  // the job never writes the column itself. OMITTED from `insertReadyMadePurchaseSchema` (§19).
  // No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no manifest entry.
  "297_ready_made_purchases_notified_at.sql",
  // Ledger `2026-09-15-d41-item-quantity` (punchlist D-41 = yes). `itinerary_items` gains
  // `quantity` — integer, additive nullable, NO DEFAULT, NO CHECK, no backfill, declared in
  // `shared/schema.ts` in the same commit (deploy-push durability rule). **NULL = ONE UNIT**, the
  // item model's own historical shape and the only reading that leaves every existing row saying
  // exactly what it already said (§13 — never 0, never a guessed count). It is UNITS of the
  // listing (D-14, ledger `2026-09-15-d14-quantity-is-units`), never the party. It lifts D-16 (a):
  // `syncItemProjection` now carries the count BOTH ways through the ONE copy-down, so a
  // multi-unit cart line can materialize onto a plan faithfully. OMITTED from
  // `insertItineraryItemSchema` and stripped in storage (§19) — units are set on the CART line
  // through D-14's rails and projected, never edited on the item. Checkout math untouched
  // (`rate × quantity` reads the cart row). No CHECK added or changed, so
  // `preflight-prod-constraints.cjs` needs no manifest entry.
  "298_itinerary_items_quantity.sql",
  // Ledger `2026-09-15-d19-plan-proposals` (punchlist D-19 = option (b)). CREATES
  // `plan_proposals` — the home of an AI proposal before the traveler applies it (CLAUDE.md
  // Locked Decision 45 (3)). A child table of `trips` on the `dmo_extracted_places` /
  // `service_route_points` pattern: FK ON DELETE CASCADE, additive, declared in
  // `shared/schema.ts` in the same commit (deploy-push durability rule). The EXPERT
  // `trip_suggestions` rail is UNTOUCHED — its `expert_id` is NOT NULL and its approve path
  // hardcodes `origin:'expert'`, so an AI author there would be the false attribution Locked
  // Decision 42 D4/D23 forbid by name. `status` is app-enforced (proposed|applied|discarded)
  // with NO DB CHECK and NO DEFAULT — the publish-trap posture, and a writer always states it.
  // `conversation_id` is ON DELETE SET NULL: deleting a thread never deletes the proposals it
  // produced. NO position and NO UNIQUE — proposals are a LOG, not an ordered list. NO payment
  // or claim column: the charge point is punchlist D-20/D-21 and adds its own. No CHECK added
  // or changed, so `preflight-prod-constraints.cjs` needs no manifest entry.
  "299_plan_proposals.sql",
  // Ledger `2026-09-15-d20-d21-proposal-charge` (punchlist D-20 = A, D-21 = A). THE APPLY IS THE
  // CHARGE POINT, and the proposal row is where the §15b claim sits. Four additive-nullable
  // columns on `plan_proposals`, all declared in `shared/schema.ts` in the same commit
  // (deploy-push durability rule): `charge_claimed_at` (the §15b pre-flight marker, written by an
  // atomic conditional BEFORE the Stripe call), `stripe_payment_intent_id` (§19a — ONE writer, the
  // apply charge path; absent from the pick-based admission schema so no body can admit it),
  // `charged_amount_cents` (server-derived at apply from the `concierge:ai_task` fee band — D-20 is
  // FLAT from `fee_bands`, never a literal, §8/§14) and `charge_basis` (`trip_pass` | `paid`,
  // app-enforced in `shared/plan-proposals.ts`). NO DB CHECK and NO DEFAULT on `charge_basis` — the
  // publish-trap posture — and NO index: every read is by primary key. NO BACKFILL: nothing has
  // ever been applied, so there is nothing true to backfill. No CHECK added or changed, so
  // `preflight-prod-constraints.cjs` needs no manifest entry.
  "300_plan_proposals_charge.sql",
  // Ledger `2026-09-15-d42-reconciliation-tallies` (punchlist D-42 = option A). The READY-MADE
  // rail finally gets the per-pass tally columns every other rail on `reconciliation_runs`
  // already has: `checked_ready_made_purchases` and `ready_made_announce_hand_offs`. Written on
  // EVERY pass — completed, skipped and failed — by the EXISTING run-row writer (`closeRun`,
  // §18 rule 1), so a scheduled pass leaves a durable record of this rail's work rather than only
  // a log line (§17 rule 2). Additive, NULLABLE, NO DEFAULT and NO CHECK (the publish-trap
  // posture), declared in `shared/schema.ts` in the same commit (deploy-push durability rule),
  // NO BACKFILL: **NULL = not tallied**, which is the only reading a pre-migration run can bear —
  // a stamped 0 would claim a pass examined zero ready-made purchases, a fact nobody has (§13).
  // No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no manifest entry.
  "301_reconciliation_runs_ready_made_tallies.sql",
  // Ledger `2026-09-15-d22-dates-confirmed` (punchlist D-22 = yes). `trips.dates_confirmed_at` —
  // the fact that separates a window the TRAVELER chose from one the platform filled in because
  // `start_date`/`end_date` are NOT NULL (the ready-made clone's `new Date()` placeholder, the two
  // expert authoring builds' synthetic window, the cart mints' today-fallback). Additive,
  // NULLABLE, NO DEFAULT and NO CHECK (the publish-trap posture), no index, declared in
  // `shared/schema.ts` in the same commit (deploy-push durability rule), and **NO BACKFILL**:
  // NULL = NOT CONFIRMED, which every reader renders as a placeholder window — never as "no
  // dates" (the columns are NOT NULL) and never as a confirmed one (§13). Never client-settable
  // (§19 — `insertTripSchema` omits it); written only by `storage.createTrip` (opt-in, when the
  // caller states the dates came from the traveler) and `storage.updateTrip` (the R-4 re-date
  // rail). No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no manifest entry.
  "302_trips_dates_confirmed_at.sql",
  // Ledger `2026-09-15-d24-d26-acceptance-columns` (punchlist D-24/D-25/D-26/D-40, all option A).
  // AN ARTIFACT IS ACCEPTED, AND A REVISION IS A ROW. `service_bookings.accepted_at` (D-24 — the
  // answer that causes completion; the DEADLINE is DERIVED from the delivery instant plus
  // `acceptanceWindowDays()`, never stored, because a stored end date is a second authority that
  // disagrees with the config the moment it moves), `service_bookings.delivered_at` +
  // `service_bookings.deliverable_file` (D-26 — the PER-BOOKING delivery, without which a revision
  // for one traveler rewrites the file every other buyer downloads), the child table
  // `booking_revision_requests` with its UNIQUE (booking_id, "position") and parent index (D-25 —
  // on the `service_route_points` pattern; the count is DERIVED from the rows, never stored, and
  // there is no `revision_status` mirror), and `provider_services.declared_artifact_deliverable`
  // (D-40 — a hybrid listing may declare ONE artifact that takes D-6 acceptance on its own while
  // the booking keeps D-7 completion; accepting it gates NOTHING about the mint). All additive,
  // NULLABLE, NO DEFAULT and NO CHECK (the publish-trap posture), declared in `shared/schema.ts` in
  // the same commit (deploy-push durability rule), and NO BACKFILL: NULL means never accepted /
  // never delivered / no per-booking artifact / not declared, each OMITTED by its readers rather
  // than zero-filled (§13). The two new `service_bookings.status` values (`awaiting_acceptance`,
  // `revision_requested`) need no migration — the column is `varchar(30)` with no CHECK, the
  // LD 44(e) posture. No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no
  // manifest entry.
  "303_booking_acceptance_and_revisions.sql",
  // THE SELLER DECLARES; THE TRAVELER HAS A WINDOW; "COMPLETED" IS SAID AT ITS CLOSE (D-36..D-39,
  // ledger `2026-09-15-d36-d39-completion-declared`). ONE column,
  // `service_bookings.completion_declared_at` — the declaration that opens the traveler's dispute
  // window, where `completed_at` stays the money event at the window's CLOSE. Additive, NULLABLE,
  // NO DEFAULT and NO CHECK (the publish-trap posture), declared in `shared/schema.ts` in the same
  // commit (deploy-push durability rule), NO BACKFILL (NULL = never declared, OMITTED by every
  // reader, §13). The deadline is DERIVED (declared_at + `declaredCompletionWindowDays()`, a
  // delegation to `holdWindowDays('service_booking')`) and never stored. The two new status values
  // (`completion_declared` on `service_bookings` and on `coordination_states`) need no migration —
  // both columns are `varchar(30)` with no CHECK, the LD 44(e) posture; `fee_payment_status`, which
  // HAS a CHECK, grows no value. No CHECK added or changed, so `preflight-prod-constraints.cjs`
  // needs no manifest entry.
  "304_booking_completion_declared.sql",
  // Ledger `2026-09-15-d28-d31-service-quotes` (punchlist D-28..D-31, all option A; the D-8 ruling's
  // columns). `service_quotes` — one row per OFFER between a traveler and a listing, FK ->
  // provider_services ON DELETE CASCADE, UNIQUE (service_id, traveler_id, "position"), amount in
  // CENTS, an explicit `expires_at` that is part of the accept claim's WHERE clause (§15), a
  // `superseded_by` self-FK for the re-quote, and `booking_id` for the row acceptance mints through
  // the EXISTING birth-rail writer (D-30). Additive, NO CHECK, NO DEFAULT on decision-bearing
  // columns, NO BACKFILL, and DECLARED in `shared/schema.ts` in the same commit (deploy-push
  // durability rule). Migration 304 is claimed by the parallel D-36..D-39 lane.
  "305_service_quotes.sql",
  // Ledger `2026-09-16-d32-d35-bundle-components` (punchlist D-32..D-35, all option A; the D-9 ruling's
  // columns). `booking_component_states` — ONE ROW PER COMPONENT of a purchased bundle, FK ->
  // service_bookings ON DELETE CASCADE, UNIQUE (booking_id, component_service_id), per-component
  // `status` app-enforced with NO CHECK, D-33's `snapshot_price_cents` server-derived from the catalog
  // at checkout. Born by the checkout claim's composer inside the birth transaction; NO BACKFILL (the
  // `componentCompletions` jsonb stays the legacy source, read and NAMED as such); DECLARED in
  // `shared/schema.ts` in the same commit (deploy-push durability rule). The new `service_bookings.
  // status` value `partially_completed` (D-34) needs no migration — `varchar(30)`, no CHECK, the
  // LD 44(e) posture. No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no entry.
  "306_booking_component_states.sql",
  // 307 (D-51; ledger `2026-09-16-bundle-partial-settlement`): A PARTIALLY FULFILLED BUNDLE SETTLES
  // ONCE BY ITS PURCHASE-TIME COMPONENT ALLOCATION. Additive nullable `booking_component_states.
  // allocation_cents` (the contract fact beside D-33's catalog fact — pro-rata of `total_amount`,
  // largest-remainder rounded to sum EXACTLY, written once at birth, NULL = not captured) and ONE
  // new table `bundle_partial_settlements` (UNIQUE (booking_id) = the §15 claim; `settled_at IS
  // NULL` = claimed-but-unpromoted, TTL-reclaimed; amounts pinned at claim). NO DEFAULT on any
  // decision-bearing column, NO CHECK, NO BACKFILL; DECLARED in `shared/schema.ts` in the same
  // commit (deploy-push durability rule). No CHECK added or changed, so
  // `preflight-prod-constraints.cjs` needs no entry.
  "307_bundle_partial_settlements.sql",
  // Expert-curated hidden-gem media may replace a landing Moment representative only with an
  // explicit exact Moment association. Nullable, no default, no backfill: city is insufficient
  // evidence to infer an occasion. The partial lookup index supports city + Moment resolution.
  "308_hidden_gems_moment_key.sql",
  // 309 — Locked Decision 50's second half (ledger `2026-09-16-bundle-component-traveler-cancel`):
  // the traveler-CANCELLED component. Two additive nullable columns on `booking_component_states`:
  // `cancel_refund_percent` (the snapshotted policy's outcome at the cancel instant, pinned in the
  // same atomic UPDATE as the `pending → cancelled` flip; the mint and the settlement read it and
  // never re-resolve) and `cancel_reason` (the traveler's words, verbatim). NO DEFAULT, NO CHECK,
  // NO BACKFILL; DECLARED in `shared/schema.ts` in the same commit (deploy-push durability rule).
  // No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no entry.
  "309_bundle_component_cancel_terms.sql",
  // 310 — ledger `2026-09-17-ai-cost-actor-id` (decision-maker ruling 2026-09-17; CLAUDE.md LD 44 (f),
  // §13, §20). ONE additive nullable `ai_cost_tracking.actor_id varchar(255)`: `users.id` is a varchar
  // while `user_id` here is a uuid, so a non-uuid-shaped account's INSERT raised 22P02 and the whole
  // cost row was lost silently. `actor_id` carries the attribution as a string; `user_id` keeps its
  // type and is written only when the id parses as a uuid. NO DEFAULT, NO CHECK, NO INDEX, NO BACKFILL;
  // DECLARED in `shared/schema.ts` in the same commit (deploy-push durability rule — this table is the
  // one CLAUDE.md names by name as the publish casualty). The rejected alternative was
  // `ALTER COLUMN user_id TYPE varchar`, which is a §20 DECLINE prompt at publish.
  // No CHECK added or changed, so `preflight-prod-constraints.cjs` needs no entry.
  "310_ai_cost_tracking_actor_id.sql",
  // 311 — Locked Decision 51 (ledger `2026-09-18-concierge-fee-cap-split`). DATA-ONLY, no ALTER,
  // no schema.ts change: (a) fills `expert_concierge_booking.max_amount` to the ratified $40.00
  // ONLY where NULL — the admin panel's own cap field, so `resolveConciergeBookingFee` finally
  // applies it; (b) deactivates the migration-258 duplicates `concierge:booking_pct` /
  // `concierge:booking_cap_cents` (kept, never dropped, description says why); (c) seeds
  // `expert_concierge_booking_expert_share` (percent, 0.75, ON CONFLICT DO NOTHING) — the
  // expert/platform split minted at completion. No CHECK added or changed, so
  // `preflight-prod-constraints.cjs` needs no entry.
  "311_concierge_fee_cap_split.sql",
  // 312 — ledger `2026-09-18-concierge-handoff` (Locked Decision 51's hand-off paragraph). TWO
  // additive nullable FKs on `affiliate_booking_requests`: `itinerary_item_id` (the plan's partner
  // item this request books) and `service_booking_id` (the concierge purchase that produced it),
  // ON DELETE SET NULL each, plus an index on `service_booking_id` and a partial UNIQUE
  // `(service_booking_id, itinerary_item_id) WHERE both NOT NULL` — the exactly-once guard for a
  // retried promotion. No DEFAULT, no CHECK, no backfill; DECLARED in `shared/schema.ts` in the
  // same commit (deploy-push durability rule). No CHECK added or changed, so
  // `preflight-prod-constraints.cjs` needs no entry; the UNIQUE is over two brand-new all-NULL
  // columns, so no prod duplicate risk.
  "312_affiliate_booking_requests_handoff_link.sql",
  // 313 — ledger `2026-09-18-platform-concierge-listing` (CLAUDE.md Locked Decision 51, "the
  // platform may itself offer Booking Concierge in every market"). DATA-ONLY, idempotent
  // ON CONFLICT DO NOTHING on every insert: one reserved `users` row (id fixed, role
  // 'local_expert', handle 'traveloure-concierge', never a login), the `platform_settings` key
  // `platform_concierge_user_id` naming it, an APPROVED `local_expert_forms` row covering all 8
  // `OPERATING_MARKETS` cities (surfacing reuses the two LIVE gates — `/api/experts`'s location
  // filter and `lead-routing.service.ts`'s scorer — no new predicate, no `expert_neighborhoods`
  // touch), a `fee_bands` row for the listing's own list price (seeded once, not read live — the
  // D4/D4b undeclared-band posture), and the APPROVED `provider_services` listing itself
  // (`created_via='seed'`, `expert_offering_type_key='booking_concierge'`). No ALTER, no CHECK,
  // no shared/schema.ts change — every referenced table already exists and is already declared —
  // so `preflight-prod-constraints.cjs` needs no new manifest entry.
  "313_platform_concierge_listing.sql",
  // 314 — ledger `2026-09-19-quote-plan-link` (CLAUDE.md Locked Decision 49, amended). TWO
  // additive nullable columns on `service_quotes`: `trip_id` (the plan the traveler was asking
  // from, ON DELETE SET NULL) and `itinerary_item_id` (the plan's own item for this listing when
  // one already existed at request time, ON DELETE SET NULL, requires `trip_id`), plus an index
  // on `trip_id`. No DEFAULT, no CHECK, no backfill; DECLARED in `shared/schema.ts` in the same
  // commit (deploy-push durability rule). No CHECK added or changed, so
  // `preflight-prod-constraints.cjs` needs no new manifest entry.
  "314_service_quotes_plan_link.sql",
  // 2026-09-21-platform-concierge-price-editable: DATA ONLY — the platform Booking Concierge
  // listing's price becomes $35 (decision-maker, 2026-09-21) and the fee_bands row's description
  // is corrected to say the admin panel now repoints the listing. No ALTER, no CHECK, no index,
  // no DEFAULT change, so `preflight-prod-constraints.cjs` needs no manifest entry. This is the
  // LAST migration that sets this price: every later change is an admin-panel edit.
  "315_platform_concierge_price_35.sql",
  // 2026-09-21-membership-writer: a PARTIAL UNIQUE index on
  // `plan_memberships.stripe_subscription_id` — the conflict target that lets the ONE membership
  // writer be an atomic `INSERT … ON CONFLICT` (§15: the statement is the guard) instead of a
  // check-then-insert that a Stripe webhook redelivery would race. DECLARED in `shared/schema.ts`
  // in the same commit (deploy-push durability). No CHECK, so no `preflight-prod-constraints.cjs`
  // manifest entry; it IS an index, so the deploy push may offer CREATE INDEX — decline it (§20).
  "316_plan_memberships_subscription_uniq.sql",
  // 2026-09-21-plan-stripe-price-ids: `plans.stripe_price_id_test` / `stripe_price_id_live` —
  // the Price a Stripe subscription Checkout Session needs. TWO columns because a price id is
  // MODE-scoped; one column would put a live id in a dev database restored from production.
  // Additive, nullable, NO DEFAULT/CHECK/backfill; DECLARED in `shared/schema.ts`. Column-only,
  // so this IS §20's one approvable publish prompt (ADD COLUMN IF NOT EXISTS matching this file).
  "317_plans_stripe_price_ids.sql",
  // 2026-09-21-membership-reconciliation: the MEMBERSHIP rail's per-pass tally on
  // `reconciliation_runs` (§17 rule 2 — every rail's work is durably recorded). NULLABLE, NO
  // DEFAULT, NO CHECK, NO BACKFILL, on the migration-301 precedent: NULL = that pass never tallied
  // this rail, never "it examined zero". Column-only, so it IS §20's one approvable publish prompt.
  "318_reconciliation_runs_checked_subscriptions.sql",
  // 2026-09-24-background-check-flags-repair (board #550): sets `requires_background_check = true`
  // on the four category keys 289's COALESCE left at their `false` DEFAULT. DATA ONLY — no ALTER,
  // no CHECK, no index — so the deploy push has nothing to offer. Idempotent.
  "319_background_check_flags_repair.sql",
  // 320 — platform webhook per-consumer event claims. Separate from shared webhook_events.
  "320_platform_webhook_consumer_idempotency.sql",
  // 2026-09-24-suggestion-names-listing (Locked Decision 52, option B): `trip_suggestions.
  // provider_service_id` — additive NULLABLE FK, ON DELETE SET NULL, NO DEFAULT, NO CHECK, NO
  // BACKFILL; declared in shared/schema.ts in the same commit. Column-only, so it is §20's one
  // approvable publish prompt; no preflight-prod-constraints manifest entry is needed.
  "321_trip_suggestions_listing.sql",
  // 2026-09-24-web-push (Locked Decision 53): `push_subscriptions` (new table, UNIQUE endpoint,
  // user index) + `notifications.push_claimed_at` (additive NULLABLE, NO DEFAULT, NO BACKFILL) and
  // its partial index. NO CHECK. All declared in shared/schema.ts in the same commit; no
  // preflight-prod-constraints manifest entry is needed.
  "322_web_push.sql",
  // Ledger `2026-09-24-live-chat-qa-sessions` (Locked Decision 54): `users.available_now_until`,
  // additive NULLABLE, NO DEFAULT, NO CHECK, NO BACKFILL; declared in shared/models/auth.ts.
  "323_available_now.sql",
  // Ledger `2026-09-24-saved-places-plan-and-share` (board #329): `saved_place_shares`, one
  // read-only share link per (user, city); additive table, NO CHECK; declared in shared/schema.ts.
  "324_saved_place_shares.sql",
  // Ledger `2026-09-25-price-basis` (Locked Decision 56): `provider_services.price_basis`
  // (`per_person` | `per_booking`, NULL read as per booking) — additive NULLABLE, NO DEFAULT, NO
  // CHECK, NO BACKFILL; declared in shared/schema.ts in the same commit.
  "325_provider_services_price_basis.sql",
  // THE ONE RECORDED EXCEPTION to 089's append-only funnel_events (decision-maker, Sep 27, 2026):
  // share tokens purged / hashed (ledger `2026-09-27-funnel-share-token-purged`) and unpaid
  // `revenue` rows flagged void (ledger `2026-09-27-funnel-revenue-on-paid`). DATA ONLY — no DDL,
  // nothing for the publish push to offer (§20). Append-only again after this file.
  "326_funnel_events_purge_share_tokens.sql",
  // Ledger `2026-09-27-migration-indexes-declared` (R175): re-creates migration 089's five
  // NON-UNIQUE funnel_events indexes, which schema.ts never declared and the deploy push therefore
  // dropped. Now declared on `funnelEvents` in shared/schema.ts in the same commit; IF NOT EXISTS,
  // no CHECK, no DEFAULT, no preflight-prod-constraints manifest entry needed.
  "328_funnel_events_indexes_redeclared.sql",
  // Ledger `2026-09-27-blog-lifecycle` (Lane C, Locked Decision 57): `blog_posts`,
  // `blog_post_sources`, `blog_post_reactions` — three NEW tables born empty with their indexes;
  // NO CHECK, NO DEFAULT on status; all declared in shared/schema.ts. §20 new-object carve-out.
  "329_blog_posts.sql",
  // Ledger `2026-09-28-city-events` (landing reorder, item 6): `city_events` — ONE NEW table born
  // empty with its (source, source_id) UNIQUE index and a starts_at index; NO CHECK, NO DB DEFAULT
  // on id; all declared in shared/schema.ts. §20 new-object carve-out (the UNIQUE is on a table the
  // same statement set creates).
  "330_city_events.sql",
  // Ledger `2026-09-29-a2-travel-time-matrix` (Track A step A2): `travel_time_matrix_refreshes` and
  // `travel_time_matrix` — TWO NEW tables born empty with their indexes (a UNIQUE on the pair+mode,
  // on the table the same file creates); NO CHECK; all declared in shared/schema.ts. §20 new-object
  // carve-out.
  "331_travel_time_matrix.sql",
  // Ledger `2026-09-29-a3-option-sets` (Track A step A3; §E2 approved R124): `plan_option_sets` and
  // `plan_options` — TWO NEW tables born empty with their indexes (a partial UNIQUE on the open
  // set's item and a UNIQUE on (set, position), both on tables this file creates); NO CHECK, NO
  // DEFAULT on status; all declared in shared/schema.ts. §20 new-object carve-out.
  "332_plan_option_sets.sql",
  // 333 — Track A step A5 (ledger `2026-09-29-a5-draft-open-set`; content sourcing brief §3/§5):
  // `content_sources` (the registry) and `place_facts` (one fact table, insert-only) — TWO NEW
  // tables born empty with plain indexes; NO CHECK, NO UNIQUE, NO DEFAULT on a status column; NO
  // seed (a deploy never adds a source). All declared in shared/schema.ts. §20 new-object carve-out.
  "333_content_facts.sql",
  // Ledger `2026-09-30-affiliate-extract-compliant` (HELD FOR RULING): affiliate_products.source
  // (which writer produced the row) + affiliate_partners.page_extract_permitted / terms_checked_at
  // (the per-partner terms gate on page extraction). Three additive nullable columns — NO DEFAULT,
  // NO CHECK, NO INDEX, NO BACKFILL; declared in shared/schema.ts. §20 ADD COLUMN carve-out.
  "334_affiliate_extract_provenance.sql",
  // city_events vertical + series_key (ledger `2026-09-30-city-events-vertical-series`). TWO additive
  // nullable columns, NO DEFAULT, NO CHECK, NO INDEX, NO BACKFILL; declared in shared/schema.ts.
  "335_city_events_vertical_series.sql",
  // 336 — Track A A9 optimizer run records (ledger `2026-09-30-a9-run-records`; product map §N2):
  // optimizer_runs (insert-only) + optimizer_run_outcomes (append-only) + itinerary_variants.run_id.
  // Additive: NO DEFAULT, NO CHECK, NO INDEX, NO BACKFILL; declared in shared/schema.ts. HELD FOR RULING.
  "336_optimizer_run_records.sql",
  // 337 — city_events.start_time_known (ledger `2026-10-01-city-events-nine-seed`): NULL/FALSE = the
  // date is known, the time is not; the card omits its start time unless TRUE. Additive, nullable, NO
  // DEFAULT, NO CHECK, NO INDEX, NO BACKFILL; declared in shared/schema.ts. APPROVED Oct 1, 2026.
  "337_city_events_start_time_known.sql",
  // 338 — beta provider commission (ledger 2026-10-02-beta-rollout-fees): reactivate beta_flat,
  // point active_provider_commission_policy at it where it is still tiered, and add
  // service_quotes.owner_share_rate (nullable, no default, no check, no index, no backfill).
  // Declared in shared/schema.ts. DATA plus ADD COLUMN IF NOT EXISTS.
  "338_beta_rollout_fees.sql",
  // 339 — insert beta_flat when 033's seed never ran (ledger 2026-10-03-beta-flat-band-insert).
  // 051 stamped 001–050 without executing them, so production has no beta_flat row and 338's
  // guarded UPDATE matched nothing. DATA ONLY: insert-if-missing on 033's column list, then
  // 338's guarded UPDATE and policy upsert. No DEFAULT, CHECK, index, or FK.
  "339_beta_flat_band_insert.sql",
  // 340 — ai_generated_itineraries.where_to_stay + facts_lookup (ledger 2026-10-03-smoke5-fixes):
  // the draft's stored Where-to-stay ranking and its place-facts lookup progress. Two additive,
  // nullable jsonb columns; NO DEFAULT, NO CHECK, NO INDEX, NO BACKFILL; declared in shared/schema.ts.
  // APPROVED Oct 3, 2026.
  "340_draft_stay_ranking_and_lookup_progress.sql",
  // 341 — content_sources.public_ok + its audit pair (ledger 2026-10-03-official-facts-public-ok,
  // ruling R-p). Three nullable columns, no DEFAULT/CHECK/index/FK, no backfill. Declared in
  // shared/schema.ts. APPROVED Oct 3, 2026.
  "341_content_sources_public_ok.sql",
  // 342 — itinerary_items.locked_at (ledger 2026-10-03-item-locks, ruling R-ah). One nullable
  // column, no DEFAULT/CHECK/index/FK, no backfill. Declared in shared/schema.ts. APPROVED Oct 3, 2026.
  "342_itinerary_items_locked_at.sql",
  // 343 — itinerary_variant_items.source_item_id, itinerary_items.source_run_id/source_variant_id
  // (ledger 2026-10-04-surface-step5-map-versions). Additive, nullable, no DEFAULT/CHECK/index/FK.
  // Declared in shared/schema.ts. APPROVED Oct 4, 2026.
  "343_version_item_provenance.sql",
  // 344 — plan_day_retimes (R-ac free re-time counter). New table, no DEFAULT/CHECK/index/FK.
  // Declared in shared/schema.ts. APPROVED Oct 4, 2026.
  "344_plan_day_retimes.sql",
  // 345 — feedback_events (ledger 2026-10-04-feedback-phase-a). New table, all columns nullable, no
  // DEFAULT/CHECK/index/FK. Declared in shared/schema.ts. APPROVED Oct 4, 2026.
  "345_feedback_events.sql",
  // 346 — place_photos (ledger 2026-10-04-step6-trip-card, R-aq). New table: NOT NULL on identity
  // columns only, no DEFAULT/CHECK/index/FK. Declared in shared/schema.ts. HELD for the founder's ruling.
  "346_place_photos.sql",
  // V31 — place_photos.position (Leon, Nov 27 2026). Additive: one nullable integer, no backfill.
  "348_place_photos_position.sql",
  // 347 — transport_legs authoring columns (work plan L1-1; R-ay/R-az/R-bf). Seven nullable columns,
  // no DEFAULT/CHECK/index/FK, no backfill. Declared in shared/schema.ts. APPROVED Oct 4, 2026.
  "347_transport_leg_authoring.sql",
  // 349 — expert_question_answers (work plan L1-13; R-bj). New table, PK only, all columns nullable,
  // no DEFAULT/CHECK/index/FK. Declared in shared/schema.ts. APPROVED Oct 4, 2026.
  "349_expert_question_answers.sql",
  // 350 — transport_legs coord_source / coord_fetched_at (ledger 2026-10-04-leg-google-coords; LD 57
  // extends to legs). Two nullable columns, no DEFAULT/CHECK/index/FK. Declared in shared/schema.ts.
  // APPROVED Oct 4, 2026.
  "350_transport_leg_coord_source.sql",
  // 351 — RETIRED, never applied: the itinerary follow-up booking-guard triggers (#1274) were rejected
  // by the decision-maker on Oct 4, 2026 (surface spec v1.3.5 §9: no functions, triggers,
  // CREATE OR REPLACE or DO blocks in any migration). The number is not reused.
  // 354 — step 7b handoff (R323): expert_suggestions (new table, PK only, nullable columns),
  // additive handoff lifecycle columns on expert_requests, and three fee_bands rows insert-if-missing
  // (values proposed). 352/353 are held by other lanes. Declared in shared/schema.ts. HELD.
  "354_handoff_suggestions.sql",
  // 355 — smoke 13 #2: refund rows the webhook wrote for a RELEASED (never captured) handoff hold
  // are marked `voided_uncaptured` — never deleted. DATA ONLY, idempotent (a second run updates
  // nothing). No schema change, so nothing to declare in shared/schema.ts. HELD.
  "355_refunds_voided_uncaptured.sql",
  // 356 — city_events.venue_locality (ledger 2026-10-05-event-real-city, R338; events-page lane 2L):
  // the town the venue is really in. One nullable column, NO DEFAULT/CHECK/index, no backfill.
  // Declared in shared/schema.ts. APPROVED by the decision-maker, Oct 6, 2026.
  "356_city_events_venue_locality.sql",
  // 357 — step 9a routing engine (ledger 2026-10-07-step9a-routing-engine): transport_legs.source
  // (nullable, no DEFAULT/CHECK/index/FK). No route cache table (Google terms; returns with OSRM in
  // 9a-ii). Declared in shared/schema.ts. HELD.
  "357_transport_legs_source.sql",
  // 358 — trips.pet_kind / trips.pet_count (ledger 2026-10-08-e1-zero-questions; R340's held shape). Two
  // nullable columns, no DEFAULT/CHECK/index/FK, no backfill. Declared in shared/schema.ts. HELD.
  "358_trips_pets.sql",
  // 359 — trips.stay_pick (ledger 2026-10-09-s1-one-stay; brief s1-one-stay.md ruling 3). One nullable jsonb,
  // no DEFAULT/CHECK/index/FK, no backfill. Declared in shared/schema.ts. HELD.
  "359_trips_stay_pick.sql",
  // 360 — the six seeded occasion descriptions that read "<name> planning experience" (ledger
  // 2026-10-09-e3-experiences-inline; E3 ruling 2). DATA ONLY: UPDATE by slug, only while the row still holds
  // the generated placeholder. No DDL, nothing to declare. APPROVED by the founder, Oct 9, 2026.
  "360_occasion_descriptions.sql",
  // 361 — content-tier tags, columns only (ledger 2026-10-09-fd2-content-tier-tags). Nullable, no
  // DEFAULT/CHECK/index/FK. Declared in shared/schema.ts. APPROVED by the founder, Oct 9, 2026.
  "361_content_tier_tags.sql",
  // 362 — content-tier tags, backfill only (same ledger). Data only, guarded by source_class IS NULL.
  // APPROVED by the founder, Oct 9, 2026.
  "362_content_tier_backfill.sql",
  // 363 — free_draft_runs (ledger 2026-10-09-fd1-free-draft-cap): a new table born empty, two indexes and a
  // partial UNIQUE on trip_id (safe: no row exists at creation). No FK. Declared in shared/schema.ts.
  // APPROVED by the founder, Oct 9, 2026.
  "363_free_draft_runs.sql",
  // 364 — the three production occasion descriptions 360 missed (anniversary, bachelor-bachelorette,
  // sports-event — production's own slugs; the seeder's `anniversary-trip` is not a production row). Ledger
  // 2026-10-10-m364-occasion-descriptions. DATA ONLY: UPDATE by slug, only while the row still holds the
  // generated placeholder. No DDL, nothing to declare. APPROVED by the founder, Oct 10, 2026.
  "364_occasion_descriptions_prod.sql",
  // 365 — hotel_cache LiteAPI static-content columns (ledger 2026-10-10-s1-d1-liteapi): six nullable columns,
  // no DEFAULT/CHECK, and a UNIQUE index on (provider, provider_hotel_id) — empty at creation because the
  // column is born NULL on every row. Declared in shared/schema.ts. APPROVED by Leon, Oct 10, 2026.
  "365_hotel_cache_liteapi.sql",
  // 366 — LiteAPI hotel margin bands (ledger 2026-10-10-s1-d2-liteapi-rates). DATA ONLY: two fee_bands rows,
  // insert-if-missing (hotel_margin_public 0.12, hotel_margin_bundle 0.06). Nothing to declare.
  // HELD: merges only with "Migration 366 SQL approved — Leon" on the S1-d-2 PR.
  "366_hotel_margin_bands.sql",
  // 367 — transport fee bands: transport_platform_commission + affiliate_transport_margin (ledger
  // 2026-10-10-tc0-transport-commission-band; LD 8).
  // DATA ONLY: INSERT … ON CONFLICT DO NOTHING, band_key first. Nothing to declare. APPROVED by Leon on the
  // TC-0 PR (#1394), Oct 10, 2026.
  "367_transport_fee_bands.sql",
  // 368 — TC-3a: the ride as a plan item (ledger 2026-10-11-tc3a-ride-item): itinerary_items exit pin
  // (two nullable columns), transport_legs superseded_at / superseded_by_item_id (nullable; P0's
  // origin='superseded' marker moved over), and the new service_transport_facts table (born empty, UNIQUE
  // service_id, FK CASCADE). All declared in shared/schema.ts. APPROVED — "Migration 368 SQL approved — Leon"
  // on #1401.
  "368_ride_item_and_transport_facts.sql",
  // 369 — TC-3 ride seed (ledger 2026-10-11-tc3-ride-seed): service_transport_facts.fact_sources + notes
  // (jsonb, nullable) and the Sagano / Hozugawa / Eizan "Kirara" rides under the reserved "Traveloure
  // Transport" account — every value from the official read, located from six OSM nodes and active
  // (service_route_points.osm_node_id). Migration 369 SQL approved by Leon — comment 00:42Z on #1405.
  "369_tc3_ride_seed.sql",
  // 371 — liteapi_bookings (ledger 2026-10-10-s1-d3a-liteapi-booking): a new table born empty, a UNIQUE on
  // prebook_id and a partial UNIQUE of one live booking per item (safe: no row exists at creation), plus a
  // status index. No FK, no DEFAULT on status, no CHECK. Declared in shared/schema.ts. 368–370 are the TC-3 lane's.
  // APPROVED — "Migration 371 SQL approved — Leon" on #1402.
  "371_liteapi_bookings.sql",
  // 370 — TC-3b: transport_option_events (ledger 2026-10-11-tc3b-ride-recommender): a new table born empty —
  // offered / accepted / skipped per trip × corridor × ride service, a UNIQUE on those four (safe: no row
  // exists at creation) and a (service_id, event) index. No FK, no DEFAULT/CHECK on event. Declared in
  // shared/schema.ts. Registered after 371 because 371 may already be stamped where this lands; registry
  // order is authoritative. HELD for Leon's approval comment on the TC-3b PR.
  "370_transport_option_events.sql",
  // 372 — TC-3b ride hard-filter facts (ledger 2026-10-11-tc3b-ride-recommender; ruling 4). DATA ONLY:
  // service_transport_facts.notes.filters (passes / payment / luggage) for the five seeded rides, derived only from
  // each row's own fact_sources entries; guarded by NOT (notes ? 'filters'). Nothing to declare.
  // HELD for Leon's approval comment on the TC-3b PR.
  "372_ride_notes_filters.sql",
  // 373 — place_lookup_outcomes (PF-1, ledger 2026-10-11-pf1-lookup-outcomes): a new table born empty, one row per
  // (plan item, Places lookup run), ids only. No FK, no CHECK, no DEFAULT on outcome. Two plain indexes. Declared in
  // shared/schema.ts. Migration 373 SQL approved by Leon — comment 20:09Z on #1419.
  "373_place_lookup_outcomes.sql",
  // 374 — reset an echoed leg mode (P0-c item 2, ledger 2026-10-12-p0c-hotfix). DATA ONLY: clears
  // transport_legs.user_selected_mode where nobody checked the leg, it equals recommended_mode and the leg is not
  // superseded. Idempotent (a cleared row no longer matches). Migration 374 SQL approved by Leon — comment 01:02Z on #1424.
  "374_reset_echoed_leg_mode.sql",
  // 375 — FE-1 (a), ledger 2026-10-12-fe1-fee-integrity: users.commission_override_platform_fee_percent,
  // the per-earner override stated as the platform fee (additive nullable numeric(5,2), no default /
  // CHECK / index / backfill). Both resolvers prefer it over the old expert-share column, which stays
  // readable. Migration 375 SQL approved by Leon — comment 19:26Z on #1437.
  "375_users_platform_fee_override.sql",
  // 376 — affiliate partner licence, attribution and public_ok (TC-2 Phase 1 decision 1, ledger
  // 2026-10-12-tc2-affiliate-legs). Three additive nullable columns on affiliate_partners; no DEFAULT,
  // CHECK, index, FK or backfill; declared in shared/schema.ts. Migration 376 SQL approved by Leon — comment 19:42Z on #1438.
  "376_affiliate_partner_licence.sql",
  // 377 — the one-booking-per-item partial UNIQUE on liteapi_bookings also covers `needs_review` (ledger
  // 2026-10-15-liteapi-review-holds-item). Index only: the new index is created before 371's is dropped; declared
  // in shared/schema.ts. Migration 377 SQL approved by Leon — comment 20:22Z on #1452.
  "377_liteapi_holding_item_index.sql",
  // 379 — LiteAPI cancel amounts (ledger `2026-10-15-liteapi-cancel-with-charges`): one additive nullable jsonb
  // column on liteapi_bookings holding `cancellation_fee`, `refund_amount` and `currency` exactly as a cancel's 200
  // returned them. No DEFAULT, CHECK, index, FK or backfill; declared in shared/schema.ts. Migration 379 SQL approved by Leon — comment 20:22Z on #1456.
  "379_liteapi_cancel_amounts.sql",
  // 378 — BOT-1 Phase 1 (ledger 2026-10-15-bot1-phase1): bot_accounts + bot_proposals (new, empty, declared in
  // shared/schema.ts; UNIQUE only on the new tables) and the platform_settings row bot_fact_default_expiry_days = 90
  // (ON CONFLICT DO NOTHING). Registered after 379, the order it landed. Migration 378 SQL approved by Leon — comment 20:31Z on #1455.
  "378_bot_accounts_and_proposals.sql",
  // 381 — launch waitlist + consent texts (LW-1a, ledger 2026-10-15-lw1a-launch-waitlist). Two NEW tables born
  // empty (no DEFAULT, CHECK or FK; every column but the key nullable) with a UNIQUE (email, market_slug) safe at
  // creation, users.signup_source (additive nullable text), plus three platform_settings seeds
  // (traveler_signup_mode=waitlist, launch_market_slug=kyoto, earn_ready_made_example_enabled=false), ON CONFLICT
  // DO NOTHING. 380 is reserved by another lane. Declared in shared/schema.ts and shared/models/auth.ts. Migration 381 SQL approved by Leon — comment 01:48Z on #1461.
  "381_launch_waitlist.sql",
  // 380 — bot_proposals.fact_id → place_facts(id) ON DELETE SET NULL (ledger 2026-10-15-bot-proposal-fact-fk), registered after 381, the order it landed. One
  // constraint, named as drizzle names it and declared in shared/schema.ts; idempotent. Migration 380 SQL approved by Leon — comment 01:33Z on #1463.
  "380_bot_proposals_fact_fk.sql",
  // 382 — FE-2 expert rate cohort (ledger 2026-10-16-fe2-beta-cohort): users.rate_cohort, rate_locked_at,
  // rate_notice_sent_at (additive nullable, no DEFAULT/CHECK/index/FK, declared in shared/models/auth.ts); the
  // expert_beta_2026 band (0.15, insert-if-missing); three platform_settings rows (insert-if-missing). founder comment: #1475 2026-10-16T16:00:52Z.
  "382_expert_rate_cohort.sql",
  // 383 — FE-2 backfill: approved travel_expert/local_expert/event_planner accounts join beta_2026, locked at their
  // approval audit timestamp else now(). DATA ONLY, idempotent; no schema change. founder comment: #1475 2026-10-16T16:00:52Z.
  "383_expert_rate_cohort_backfill.sql",
  // 384 — ticker_items (LW-1f, ledger 2026-10-16-lw1f-kyoto-ticker). One NEW table, no DEFAULT, CHECK, FK or index;
  // every column but the key nullable; four seed rows (Marketing's lines, two inactive) ON CONFLICT (id) DO NOTHING.
  // 382/383 are taken by FE-2 (#1475). Declared in shared/schema.ts. Migration 384 SQL approved by Leon — comment 18:26Z on #1481.
  "384_ticker_items.sql",
  // 385 — editorial house account (ED-1b, ledger 2026-10-16-ed1b-editorial-house-account). DATA ONLY: one users row
  // (no password, role 'user', no handle) and the platform_settings row editorial_user_id; both ON CONFLICT DO NOTHING.
  // HELD until the decision-maker approves the SQL on its PR.
  "385_editorial_house_account.sql",
  // 386 — transport_legs.routed_departure_local (9b-b, ledger 2026-10-16-9b-b-legs-off-google; 9b spec ED2). One
  // nullable text column, no DEFAULT/CHECK/FK/index, no backfill: plan-tz "HH:MM" the leg was routed for. Declared
  // in shared/schema.ts. Migration 386 SQL approved by Leon — comment 06:34Z on #1495. (385 is ED-1b's house account, #1491.)
  "386_transport_legs_routed_departure_local.sql",
  // 388 — calendar_feeds + phone_delivery_choices (§8 phone delivery, ledger 2026-10-17-phone-delivery-calendar). Two NEW
  // tables born empty: no DEFAULT, CHECK or FK; a UNIQUE index on the token hash and two lookup indexes. 385–387 are
  // taken by open PRs. Declared in shared/schema.ts. Held for founder comment on #1500.
  "388_calendar_feeds.sql",
  // 387 — itinerary_items.coord_source (GC-1, ledger 2026-10-17-gc1-google-coords). One nullable text column, no
  // DEFAULT, CHECK, index, FK or backfill; NULL = Google. 385/386 are reserved by other lanes. Declared in
  // shared/schema.ts. founder comment: #1498 2026-10-17T06:27:40Z.
  "387_itinerary_item_coord_source.sql",
  // 389 — osm_place_coords + admin_place_coords (LG-1, ledger 2026-10-17-lg1-osm-place-coords). Two NEW tables born
  // empty, keyed by the Google place id: a primary key only — no DEFAULT, CHECK, FK or other index. OSM points kept
  // apart from place_facts/itinerary_items (ODbL share-alike). Declared in shared/schema.ts. founder comment: #1525 2026-10-18T00:38:38Z.
  "389_open_place_coords.sql",
  // 390 — open_place_coords (keyed by the open source's own id, Google place id nullable) + itinerary_item_open_coords
  // (item → open place, one per item, FKs ON DELETE CASCADE). Two NEW tables; the 389 rows naming their OSM element are
  // copied in (ON CONFLICT DO NOTHING). LG-1 re-key, ledger 2026-10-18-lg1-open-coords-rekey. Declared in shared/schema.ts.
  "390_open_coords_rekey.sql",
  // 391 — itinerary_item_open_coords_review (one NEW table, PK only, no DEFAULT/CHECK/FK) + platform_settings
  // open_coord_max_drift_m = 500. Pulled item → open place links are recorded here and leave routing; open_place_coords
  // is never moved. LG-2 Ask 1, ledger 2026-10-18-lg2-open-coord-review. Declared in shared/schema.ts.
  "391_open_coord_review.sql",
  // 392 — DELETE FROM travel_time_matrix (data only; the stored Google Route Matrix cells). The table, its declaration and
  // travel_time_matrix_refreshes' run rows stay. LG-2, ledger 2026-10-18-lg2-route-matrix-delete.
  "392_travel_time_matrix_cells_delete.sql",
  // 393 — DATA ONLY: two Gion itinerary_items (full ids) renamed "Gion District Walk" while their title still
  // contains "geisha spotting". Idempotent. LG-2 Ask 9, ledger 2026-10-18-lg2-banned-phrases.
  "393_gion_district_walk_titles.sql",
  // EV-P0 PR 3: data only — re-tags official last-entry / last-train expert rows that 362 tagged local to
  // public + link_only, what placeFactTags answers. Idempotent. Ledger 2026-10-18-fact-tags-exhaustive.
  "394_place_facts_feasibility_retag.sql",
  // CS-1 item 1: source sign-off columns (additive, nullable) and the empty place_photo_blocks table. HELD.
  // Ledger 2026-10-18-cs1-source-signoff. Declared in shared/schema.ts.
  "395_source_signoff_and_photo_blocks.sql",
  // 396 — open_place_coords gains entered_by, checked_at, point_basis, note (additive nullable, no DEFAULT/CHECK/index):
  // who entered a hand-picked OSM point and what it is. LG-2 Ask 7, ledger 2026-10-19-lg2-admin-osm-points. Declared in
  // shared/schema.ts.
  "396_open_place_admin_entry.sql",
  // 397 — SH-1 item 12: users.is_test, nullable boolean, no default (NULL = not a test account by flag).
  // Merged in #1581. Ledger 2026-10-19-sh1-test-flag.
  "397_users_is_test.sql",
  // 398 — DATA ONLY: SH-1 item 1 seed copy. Carries the never-say edits made to the insert-only seeders onto rows they
  // already wrote: each UPDATE is matched by the row's id/slug (or its seeder key) AND only while the exact old text is
  // present, so it is idempotent and never clobbers a hand edit. Merged in #1582. Ledger 2026-10-19-sh1-banned-copy.
  "398_sh1_seed_copy.sql",
  // 399 — DATA ONLY: the IMAGINE NOH continuous-run row (manual / imagine-noh-2026) gets withdrawn_at while it is still
  // live; nothing deleted. The four shows are seeded as one row each. SH-1 item 5, ledger 2026-10-19-sh1-show-dates.
  "399_imagine_noh_run_withdrawn.sql",
  // 400 — Kyoto feed cleanup. Additive nullable columns on travel_pulse_hidden_gems (hidden_at, hours,
  // admission, source_url, image_credit, fact_checked_on, description_hidden_at) and travel_pulse_happening_now.hidden_at
  // (no DEFAULT/CHECK/index) plus the idempotent Kyoto hide, reword, neighbourhood and card data.
  // The Meguro River light-up is hidden by title and not deleted. Ledger 2026-10-20-kyoto-feed-cleanup.
  "400_kyoto_feed_cleanup.sql",
  // 401 — fever_address_geocodes: permanent Nominatim cache for a Fever address that has no coordinates.
  // PK only, no DEFAULT, no CHECK, no extra index. Ledger 2026-10-21-blog-checks-fever-area. Declared in
  // shared/schema.ts.
  "401_fever_address_geocodes.sql",
  // 402 — Dinner host category + service_provider_forms.has_license (nullable boolean,
  // no DEFAULT/CHECK). Ledger 2026-10-21-supply-registration-fixes. HELD for Leon's comment.
  "402_supply_registration.sql",
  // 403 — city-knowledge banks, attempts, and retake grants. No DEFAULT, no CHECK.
  // The Kyoto file stays unverified; sign-off is a hash on the bank row.
  // Ledger 2026-10-21-city-knowledge-test. HELD for Leon's comment.
  "403_city_knowledge_test.sql",
  // Ops gap 7: contact_submissions.first_response_at, nullable, no default. Ledger 2026-10-22-support-intake-queue.
  // HELD for "Migration 404 SQL approved — Leon".
  "404_contact_first_response.sql",
  // 405 — DATA ONLY. Japan country-level Hanami title/event_type/tips and Koyo tips. Exact title +
  // country, and only while the old text is present. No ALTER. HELD for "Migration 405 SQL approved — Leon".
  // Wording held for "Wording approved — Leon". Ledger 2026-10-23-season-bands-admin-windows.
  "405_season_band_copy.sql",
  // 406 — boot_seed_stamps. Additive table, PK only, no DEFAULT, no CHECK, no extra index.
  // HELD for "Migration 406 SQL approved — Leon". Ledger 2026-10-22-boot-seed-stamps.
  // Declared in shared/schema.ts.
  "406_boot_seed_stamps.sql",
  // 407 — DATA ONLY. Japan country-level Koyo tips cleared. Exact title + country, country-level
  // rows only, and only while the old tips text is present. No other column changes. No ALTER.
  // HELD for "Migration 407 SQL approved — Leon". Ledger 2026-10-23-koyo-drop-tips.
  "407_koyo_country_tips.sql",
  // 408 — users.payout_method_type + users.payout_handle. Additive nullable, no DEFAULT, no CHECK.
  // HELD for "Migration 408 SQL approved — Leon". Ledger 2026-10-23-payout-setup-server.
  // Declared in shared/models/auth.ts.
  "408_payout_setup.sql",
  // 409 — experience_themes, experience_theme_suggestions, provider_services.theme_id.
  // Additive nullable, no DEFAULT on the theme column, no CHECK, no backfill.
  // HELD for "Migration 409 SQL approved — Leon". Ledger 2026-10-23-experience-themes.
  // Declared in shared/schema.ts.
  "409_experience_themes.sql",
  // 410 — DATA ONLY. Four popular-cities gems: discovery_status trending → emerging,
  // matched by (city, place_name), and only while the status is still trending.
  // No ALTER. The gem table has no slug column. HELD for Leon's comment.
  // Ledger 2026-10-24-discovery-status-emerging.
  "410_discovery_status_emerging.sql",
  // 411 — email_outbox.expires_at. Additive nullable timestamptz, no DEFAULT,
  // no CHECK, no index, no backfill. NULL stays NULL. HELD for
  // "Migration 411 SQL approved — Leon". Ledger 2026-10-25-email-outbox-expires-at.
  // Declared in shared/schema.ts.
  "411_email_outbox_expires_at.sql",
  // 412 — plan_day_restore_snapshots. One row per replaced day, written in the apply-days
  // transaction. Additive table, no CHECK, no backfill. Index DESC NULLS FIRST.
  // 411 is PR #1696 (email_outbox expires_at), so this file is 412.
  // HELD for "Migration 412 SQL approved — Leon". Ledger 2026-10-25-d3-restore-day.
  // Declared in shared/schema.ts. Retention: 14 days, newest per day, purged at the next apply.
  "412_plan_day_restore_snapshots.sql",
  // 413 — user_experiences.host_note, venue_address, rsvp_by. Three additive nullable columns,
  // no DEFAULT, no CHECK, no index, no backfill. HELD for "Migration 413 SQL approved — Leon".
  // Ledger 2026-10-28-guest-landing-fields. Declared in shared/schema.ts.
  "413_guest_landing_event_fields.sql",
  // 414 — invite_send_log.outbox_id. One additive nullable bigint. No DEFAULT,
  // no CHECK, no index, no FK, no backfill. HELD for "Migration 414 SQL approved — Leon".
  // Ledger 2026-10-28-invite-send-state-server. Declared in shared/guest-invites-schema.ts.
  // The organizer send state is derived; this column is the pointer, not a status.
  "414_invite_send_log_outbox_id.sql",
  // 415 — consent_records. New table only. waitlist_id FK to launch_waitlist(id)
  // ON DELETE CASCADE, market_slug, UNIQUE (waitlist_id, consent_key).
  // Does not alter launch_waitlist. No DEFAULT, no CHECK, no IP, no backfill.
  // HELD for "Migration 415 SQL approved — Leon". Ledger 2026-10-29-waitlist-consent-server.
  // Declared in shared/schema.ts.
  "415_consent_records.sql",
  // 416 — service_bookings.payout_snapshot. Additive nullable jsonb, no DEFAULT,
  // no CHECK, no index, no backfill. NULL = this accept did not snapshot a block.
  // HELD for "Migration 416 SQL approved — Leon". Ledger 2026-10-29-provider-payout-block.
  // Declared in shared/schema.ts.
  "416_provider_payout_snapshot.sql",
  // 417 — event_invites.plan_trip_id and plan_user_id. Two additive nullable varchars.
  // FKs to trips(id) and users(id), both ON DELETE SET NULL. No default, no check,
  // no index, no backfill. HELD for "Migration 417 SQL approved — Leon".
  // Ledger 2026-10-29-invite-plan-around-event. Declared in shared/guest-invites-schema.ts.
  // 416 is held by row 292a (service_bookings.payout_snapshot) and is not on main.
  "417_event_invites_plan_trip_id.sql",
  // 418 — platform_webhook_consumers.claimed_at. One additive nullable timestamp. No default,
  // no check, no index, no backfill. HELD for "Migration 418 SQL approved — Leon".
  // Ledger 2026-10-30-row98-webhook-dedupe-replay. Declared in shared/schema.ts.
  "418_platform_webhook_consumers_claimed_at.sql",
  // 420 — DATA ONLY. Four Kyoto discover gems: image_url + image_credit.
  // Replaces three 404 Unsplash URLs and Ginkaku-ji's null photo with Wikimedia
  // Commons files. No ALTER. HELD until the owner approves the SQL on the pull
  // request. 418 is PR #1785. 419 is PR #1794.
  // Ledger 2026-10-30-row250-kyoto-discover-photos.
  "420_kyoto_gem_photo_credits.sql",
  // 421 — DATA ONLY. Kyoto seed cleanup (row 300a): address, crowd-line copy,
  // Ginkaku-ji admission and autumn viewing, and photo credits the 299a file
  // did not cover. No ALTER. HELD for Leon's comment. 419 is the WL-B supply
  // sign-up migration and is not on main.
  // Ledger 2026-10-31-row300a-kyoto-seed-cleanup.
  "421_kyoto_seed_cleanup.sql",
  // 422 — discover_tile_panel_facts and discover_tile_panel_photos.
  // Additive tables. No CHECK. No DEFAULT on reviewed_at or photo_rights_ticked.
  // Index idx_discover_tile_panel_facts_tile_id, and a unique (tile_id, position)
  // on the photo table. Declared in shared/schema.ts.
  // HELD. The SQL file is unchanged. 421 is the Kyoto seed cleanup.
  // 423 stays reserved. Registered beside 424, 425 and 426.
  // Ledger 2026-10-31-row303a-tile-detail-panel.
  "422_discover_tile_panel.sql",
  // 423 — email_suppressions. New table only. Unique (email, reason).
  // No DEFAULT, no CHECK, no backfill. Declared in shared/schema.ts.
  // Z-21, fix-queue row 171. HELD. 421 is PR #1804. 422 is PR #1803.
  "423_email_suppressions.sql",
  // 424 — users.apple_sub. Additive nullable text, no DEFAULT, no CHECK, no
  // backfill. Partial unique index where apple_sub IS NOT NULL.
  // HELD until Leon approves the SQL on the pull request.
  // Ledger 2026-10-31-sign-in-with-apple. Declared in shared/models/auth.ts
  // (re-exported from shared/schema.ts). 421 is open PRs #1804 and #1802.
  // 422 is #1803. 423 is reserved for #1802.
  "424_users_apple_sub.sql",
  // 425 — DATA ONLY. #1796 follow-ups: hide the Yoshida Sanso Ryokan seeded card
  // (hidden_at while NULL) and NULL image_url / image_credit where a Kyoto row
  // still stores one of three 404 Unsplash URLs. No ALTER. HELD until the owner
  // approves the SQL on the pull request. 421–423 are open PRs #1804, #1803
  // and #1802; 424 is #1807. Ledger 2026-10-31-kyoto-1796-followups.
  "425_kyoto_1796_followups.sql",
  // 426 — concierge_task_kinds and provider_service_concierge_tasks.
  // Additive tables, no DEFAULT, no CHECK, no listing backfill.
  // Does not alter provider_services or expert_offering_types.
  // HELD. The SQL file is unchanged. 425 is 425_kyoto_1796_followups.sql.
  // Declared in shared/schema.ts.
  "426_cn1_concierge_task_kinds.sql",
  // 427 — DATA ONLY. #1796 follow-up, item 7: Yoshida Sanso's description and why line
  // (one approved rewording, the rest removals), and the superlatives 421 left on
  // Philosopher's Path, the pre-dawn hike and the dawn tunnel. Written only while a
  // column still holds 421's output or the text before 421. No ALTER. HELD until the
  // owner approves the SQL on the pull request. 422 and 423 are open PRs; 426 is #1816.
  // Ledger 2026-10-31-kyoto-1796-item7.
  "427_kyoto_1796_item7_copy.sql",
  // Row 306 (CS-3 brief 10, selection profile): selection_events, one coarse row per planner action while
  // `selection_profile` is on. HELD until the owner approves the SQL on the pull request.
  // Ledger 2026-11-01-row306-selection-profile-server.
  "428_selection_events.sql",
  // 429 — trip_expert_advisors.source (no DEFAULT; UPDATE backfill 'handoff')
  // and access_until timestamptz NULL. HELD until Leon approves the SQL.
  // Declared in shared/schema.ts. No CHECK.
  "429_concierge_engagement_access.sql",
  // 430 — CN-1e: concierge_tasks + concierge_task_events (the concierge task log). Two new
  // tables, no DEFAULT, no CHECK. Declared in shared/schema.ts. HELD until Leon approves the SQL.
  // Ledger 2026-11-01-cn1e-concierge-task-log.
  "430_cn1e_concierge_tasks.sql",
  // 431 — P-8 content round 3: feed_rec_label 'Recommended' → 'Picked for your days', the
  // template chip "Popular but Spacious" → "Spacious", and the "Most Popular" sort option removed.
  // DML only. HELD until Leon approves the SQL. Ledger 2026-11-03-p8-content-round-3.
  "431_content_round3_labels.sql",
  // 432 — GATE-1 + PARTNER-1: WAIT-1's two platform_settings rows (live_market_slugs, market_launch_dates), the
  // editorial_description / editorial_reviewed_at columns on fever_event_cache, activity_cache, hotel_cache and
  // affiliate_products (declared in shared/schema.ts), and the proposal description copy. HELD until Leon approves
  // the SQL. Ledger 2026-11-03-gate1-partner1.
  "432_waitlist_markets_and_partner_editorial.sql",
  // 433 — GATE-1B: trips.guest_session_hash + guest_claimed_at (nullable, no default) and two partial indexes, all
  // declared in shared/schema.ts. SQL per the architect's GATE-1B rulings (Nov 4, 2026). Ledger
  // 2026-11-04-gate1b-guest-plan.
  "433_guest_plans.sql",
  // 434 — round 2 COPY K-1/K-3: two data UPDATEs keyed on the exact current text (expert_offering_types
  // local_perfect_day display_name; experience_types travel description). DATA ONLY. Per the round 2 rulings
  // (Nov 4, 2026). Ledger 2026-11-04-round2-exp-qa.
  "434_round2_copy_values.sql",
  // 435 — Lane 1 A-5: dedupe live guest plans per session (keep the earliest, move items, delete the rest) and a unique
  // partial index on trips.guest_session_hash, declared in shared/schema.ts. Ledger 2026-11-05-lane1-guest-save-rail.
  "435_guest_plan_one_per_session.sql",
  // 436 — Lane 1 A-11: unique index on itinerary_items (trip_id, content_type, content_id) WHERE content_id IS NOT NULL,
  // declared in shared/schema.ts. Index only. Ledger 2026-11-05-lane1-guest-save-rail.
  "436_itinerary_item_one_per_source.sql",
  // 437 — Lane 1 A-18: editorial OSM coordinates on four Kyoto gems that have no point. DATA ONLY. Ledger
  // 2026-11-05-lane1-guest-save-rail.
  "437_kyoto_gem_coordinates.sql",
  // A-35: the plan's fine occasion slug on trips (nullable, no default). Ledger 2026-11-05-lane3-occasion.
  "438_trip_occasion_slug.sql",
  // Kyoto events seed: seven factchecked city_events rows, data only, idempotent. Ledger 2026-11-05-kyoto-events-seed.
  "439_kyoto_events_seed.sql",
  // R3-15: "perfect" removed from six travel_pulse_hidden_gems descriptions, data only, idempotent. Ledger
  // 2026-11-05-r3-followups.
  "440_r3_perfect_copy.sql",
  // 441 — A-18 follow-up: editorial OSM coordinates on fourteen more Kyoto gems that have no point (sheet rows 22–35).
  // DATA ONLY, idempotent. Ledger 2026-11-05-kyoto-gem-coordinates-441.
  "441_kyoto_gem_coordinates_2.sql",
  // FU-CAP2-1: OSM venue points on the seven Kyoto events 439 seeded; fill-only-NULL, data only. Ledger
  // 2026-11-06-kyoto-event-venue-points (LD 59 amended).
  "442_kyoto_event_venue_points.sql",
  // FU-R4-11: published opening / closing times on four of 439's Kyoto events (factcheck tab); time of day only, date
  // untouched, fill-only; data only. Ledger 2026-11-06-kyoto-event-times.
  "443_kyoto_event_times.sql",
  // 444 — slice 0 (Addendum A v2): staff_market_assignments, staff_approved_at/by on service_provider_forms and
  // provider_services, bot_proposals.assigned_to, bot_audit_logs, two platform_settings rows, and admin →
  // platform_admin. The owner statement is NOT here (Leon runs it by hand; his id never goes in a commit). Ledger
  // 2026-11-10-slice0-staff-roles.
  "444_slice0_staff_roles.sql",
  // 445 — launch_waitlist unique index becomes (email, market_slug, role) so one address can
  // hold a traveler row and an expert or provider row in the same market. Index only.
  // Leon approved this file on Nov 11, 2026, and restated that on the pull request on Nov 12.
  "445_launch_waitlist_email_market_role.sql",
  // 446 — Kyoto gem covers: the research Sheet's final rows on existing gems, image_url + image_credit only,
  // keyed by gem_id or (city, place_name). DATA ONLY, idempotent. Ledger 2026-11-28-kyoto-gem-commons-covers.
  "446_kyoto_gem_photos.sql",
  // 448 — Momentum rail photos: one Wikimedia Commons file per travel_pulse_cities row, so the rail's
  // isAllowedOwnOrCommonsPhoto gate passes. DATA ONLY (image_url + thumbnail_url), idempotent. The credit lives in
  // shared/city-photos.ts, not in a column. Ledger 2026-11-29-momentum-commons.
  "448_momentum_city_photos.sql",
  // 449 — all 21 momentum-rail photos move to Unsplash (image_url + thumbnail_url), idempotent; no
  // INSERT and no credit column. Ledger 2026-11-30-momentum-unsplash.
  "449_momentum_unsplash_photos.sql",
  // 450 — Listing stock photos: NULL the 45 Unsplash URLs on provider_services.service_image and
  // service_provider_forms.photo1 (photo1 lives on the form, not on `vendors`).
  // DATA ONLY, idempotent, exact-match (host uploads untouched). Ledger 2026-11-30-listing-stock-photo-sweep.
  "450_listing_stock_photos_null.sql",
  // 451 — the momentum rail's people pass: all 21 travel_pulse_cities rows get a daylight landmark photo
  // with candid people in frame (image_url + thumbnail_url only), idempotent, keyed by city_name. Every URL
  // is images.unsplash.com so isAllowedMomentumPhoto accepts it; the credit stays in shared/city-photos.ts.
  // Ledger 2026-11-30-momentum-451-people-pass.
  "451_momentum_city_tile_people.sql",
  // 452 — Leon, Nov 30 2026: providers and experts pay 0% platform commission for now (the 7% traveler
  // fee, capped at $25, is the only fee). DATA ONLY: beta_flat, expert_beta_2026 and expert_standard go to
  // default_rate 0 / min_rate 0 with their descriptions rewritten, and per-expert overrides that charged a
  // fee are zeroed (the deprecated earner-share column goes to 100, not 0 — 0 there would take the whole
  // line). traveler_service_fee, ready_made_trip, provider_rails and the category/tier bands are untouched.
  // Ledger 2026-11-30-zero-platform-commission. (451 is the people pass, hence 452.)
  "452_zero_platform_commission.sql",
  // 453 — Stripe reconciliation drift-alert suppression: ONE additive table recording an operator's
  // "known test item" adjudication without touching the append-only exception fact. Ledger
  // 2026-11-30-reconciliation-suppression.
  "453_reconciliation_exception_suppressions.sql",
  // 454 — the QA checklist saved on the SERVER (additive only): per-admin statuses/notes jsonb,
  // tester, started_at, updated_at. Ledger 2026-11-30-qa-checklist-server.
  "454_qa_checklist_progress.sql",
  // 455 — DATA ONLY: pause every seeded fixture listing (the six seeder families) so a
  // production /services cannot serve demo supply; approval_status is untouched and the
  // UPDATE is idempotent. Ledger 2026-12-01-hide-seeded-fixture-listings.
  "455_hide_seeded_fixture_listings.sql",
  // 456 — itinerary_items.day_number may be NULL so an add with no chosen day is an Idea.
  // No CHECK and no index on the column (verified against pg_constraint / pg_indexes). DROP NOT NULL
  // is idempotent. No backfill. Declared nullable in shared/schema.ts.
  "456_itinerary_items_day_number_nullable.sql",
  // 457 — plan_checklist_items for the traveler Checklist panel (PR C, ledger
  // 2026-12-03-r3-occasion-layouts-pr-c). Additive, idempotent, no CHECK, no backfill.
  "457_plan_checklist_items.sql",
  // 458 — city_events card line and photo credit fields. Additive, nullable, no CHECK, no backfill.
  // Ledger 2026-12-03-unsplash-photos; local only until Leon approves the SQL.
  "458_city_events_photo_credit.sql",
  // 459 — DATA ONLY: the Pontocho gem's Commons cover and exact credit, plus its title rename to
  // "Pontocho Alley Stroll". Idempotent: the WHERE names the previous title, so a second run matches
  // 0 rows. Leon, Dec 5 2026.
  "459_pontocho_photo.sql",
  // 460 — tile_hooks: one authored, approved hook per stable tile subject. Additive, idempotent
  // CREATE TABLE IF NOT EXISTS; no backfill and no other table change. H2, 2026-12-05.
  "460_tile_hooks.sql",
  // 461 - DATA ONLY: assign the known null-area Kyoto cards by id. city_events uses neighbourhood_id;
  // the Kurama & Kibune INSERT is a no-op where the row exists. Idempotent.
  "461_area_assignments.sql",
  // 462 — Market Builder P1: AES-GCM provider credentials, one active row per provider. Additive,
  // idempotent; no backfill, no seed. 2026-12-06.
  "462_ai_provider_credentials.sql",
  // 463 — Market Builder P2: stage model routing, empty price table, budget settings. Additive.
  "463_ai_stage_models_and_prices.sql",
  // 464 — Market Builder P2: prompt-free call log. Additive.
  "464_ai_call_log.sql",
  // 465 - market profiles + eight timezone parity rows. Additive.
  "465_market_profiles.sql",
  // 466 - area covers + seven Kyoto parity rows. Additive.
  "466_area_covers.sql",
  // 467 - tile_hooks source widening. Constraint swap is idempotent.
  "467_tile_hooks_source.sql",
  // 468 - correct local 465 status seeds: only Kyoto live. Additive, idempotent.
  "468_market_profiles_seed_status.sql",
  // 469 - Market Builder P4: builds, steps, artifacts, gates. Additive.
  "469_market_builder_runs.sql",
  // 470 - versioned artifacts, gate snapshots, wider spend scale. Additive.
  "470_market_builder_artifact_gate_columns.sql",
  // 471 - per-item subject key. Approved Dec 8 2026.
  "471_market_builder_subject_key.sql",
  // 473 - per-field provenance. Approved Dec 8 2026.
  "473_content_field_provenance.sql",
  // 474 - city event official site URL, separate from the ticket link. Approved Dec 9 2026.
  "474_city_events_official_url.sql",
  // 475 - shareable plan link, whole-plan and per-event RSVPs, and anonymous hearts. Four NEW tables, born
  // empty: additive only, no CHECK, no backfill, no default rows. Idempotent per AUTHORING.md. SQL approved
  // by Leon Dec 8 2026; ledger 2026-12-08-plan-share-rsvp. All four tables and every index are declared in
  // shared/schema.ts in the same commit (deploy-push durability rule).
  "475_plan_share_rsvp.sql",
  // 481 - card photos: the proposal queue, the event and expert photo lists, the item-level "no licensed photo"
  // verdict, and the credit links/approval columns the shared credit line needs. Additive, born empty, no backfill.
  // Owner-approved Dec 10 2026 for local use; shared/schema.ts declares every object (deploy-push durability).
  "481_card_photos_gallery_storage.sql",
  // 482 - transport fields on provider services and ready-made trips, and a ready-made's Good to know list.
  // Additive, nullable, no default, no CHECK, no backfill. Value sets are enforced in shared/schema.ts.
  // Owner-approved Dec 10 2026 for local use.
  "482_transport_fields.sql",
  // 483 - a ready-made's live copy, pending edits, reviewer notes, monthly check and pause columns, the buyer concern
  // outcome on the purchase row, and pets welcome. Eleven additive, nullable columns: no default, no CHECK, no index,
  // no backfill. Value sets are enforced in shared/schema.ts. Owner-approved Dec 11 2026 for local use.
  "483_ready_made_live_copy.sql",
  // 484 - adaptive AI planner fields: trips.anchor_neighborhood_id, itinerary_items.source_kind and
  // itinerary_items.source_label. Three additive nullable columns: no DEFAULT, no CHECK, no index, no FK, no
  // backfill. Idempotent. All three are declared in shared/schema.ts in the same commit. Authored on the
  // Planning lane; 476 to 480 were never used.
  "484_adaptive_ai_fields.sql",
  // 485 - local events posted by local experts: the expert_event_submissions table (born empty, two plain indexes) and
  // four nullable columns on city_events (venue_address, price_kind, price_cents, price_currency). No CHECK, no
  // backfill. 484 is the Planning lane's number. Owner-approved Dec 11 2026 for local use.
  "485_expert_event_submissions.sql",
  // 486 - group date polls: plan_date_polls, plan_date_poll_options, plan_date_poll_voters and
  // plan_date_poll_votes. Four NEW tables, born empty: additive only, no CHECK, no backfill. Idempotent. SQL
  // approved by Leon Dec 11 2026. All four tables and every index are declared in shared/schema.ts in the same
  // commit. Authored on the Planning lane; 485 is the Details lane's number.
  "486_group_date_polls.sql",
  // 487: venue "what's on" pages. The event_venues table (born empty) and the nullable city_events.venue_id.
  // 486 is Planning's number.
  "487_venue_whats_on.sql",
  // 488 - "Interested" on feed events: content_interests. One NEW table, born empty: additive only, no CHECK, no
  // backfill. Idempotent. SQL approved by Leon Dec 11 2026. The table and both indexes are declared in
  // shared/schema.ts in the same commit. Authored on the Planning lane; 487 is the Details lane's number.
  "488_interested_popular.sql",
  // 489: weekend digest send ledger. The weekend_digest_sends table (born empty), unique on account and week.
  // 488 is Planning's number.
  "489_weekend_digest.sql",
  // 491: the Content Studio's content store. The expert_content_items table (born empty, two plain
  // indexes, no CHECK, no backfill). No existing table is changed. 490 is the Plus lane's number.
  // Approved by Leon Dec 12 2026.
  "491_expert_content_studio.sql",
] as const;
