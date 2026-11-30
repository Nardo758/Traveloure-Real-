-- 452 — Leon, Nov 30 2026: providers and experts pay 0% platform commission for now.
-- The only fee the platform charges is the traveler service fee (7%, capped at $25), and it is
-- added to the traveler's charge, never taken out of what the provider or expert earns.
--
-- DATA ONLY. No ALTER, no CHECK, no index, no DEFAULT, no INSERT of a band that does not exist:
-- three rows change and, where an admin has set a per-expert override that charges a fee, that
-- override stops charging one. Every statement is a no-op on a second run.
--
-- 1. The three provider/expert TAKE bands go to 0% with a 0% floor:
--      beta_flat          — the provider line's band while active_provider_commission_policy
--                           is beta_flat (migrations 033, 338, 339).
--      expert_beta_2026   — the FE-2 beta cohort's band on planning fees (migration 382).
--      expert_standard    — the ordinary expert band and the resolver's last-resort band
--                           (migrations 033, 174).
--    max_rate is left where it was: the bands are still admin-editable and a later decision can
--    raise them from /admin/fee-bands without a deploy. min_rate moves to 0 so a 0% default is
--    a legal band and the admin PATCH accepts 0.
--
-- 2. The descriptions are rewritten because the old text states the OLD split ("platform take
--    0.15, expert keeps 0.85" and friends). A description that still advertises a 15/85 or a
--    25/75 split beside a 0% rate is the kind of stale number /admin/fee-bands exists to prevent.
--
-- 3. Per-expert overrides. `users.commission_override_platform_fee_percent` is stated as the
--    PLATFORM FEE (%), so an override that charges a fee becomes 0. The deprecated
--    `commission_override_expert_share_percent` is stated as the EARNER's share, so its
--    fee-free value is 100, NOT 0 — writing 0 there would take the whole line. The two columns
--    keep their existing precedence (platform-fee column wins, `resolveCommissionOverride`).
--
-- DELIBERATELY UNTOUCHED: `traveler_service_fee` (the 7% / $25-cap band the traveler pays),
-- `ready_made_trip`, `provider_rails`, and every category/tier band. Those are not the
-- provider/expert take and this ruling does not change them.
--
-- Accepted quotes and existing bookings are untouched by design: each carries its split in
-- `service_bookings.platform_fee` / `provider_earnings` (and a quote pins `owner_share_rate` at
-- issue), and no reader re-resolves those columns. A band edit therefore reprices nothing that
-- was already accepted.

UPDATE fee_bands
   SET default_rate = 0,
       min_rate = 0,
       description = 'Provider beta commission. Governs while active_provider_commission_policy is beta_flat. Platform take 0 (the provider keeps 100% of the line price) for the beta; travelers pay the separate traveler service fee. Admin-editable from /admin/fee-bands without a deploy.'
 WHERE band_key = 'beta_flat';

UPDATE fee_bands
   SET default_rate = 0,
       min_rate = 0,
       description = 'Beta-cohort expert commission on planning fees: platform take 0 (the expert keeps 100% of the planning fee) while the cohort applies, until expert_beta_end_date. Its rate cannot be edited while any expert is in the cohort; create a new cohort instead.'
 WHERE band_key = 'expert_beta_2026';

UPDATE fee_bands
   SET default_rate = 0,
       min_rate = 0,
       description = 'Default expert commission on planning fees: platform take 0 (the expert keeps 100% of the planning fee) during the beta. The resolver''s last-resort band when no policy band governs; admin-editable from /admin/fee-bands.'
 WHERE band_key = 'expert_standard';

UPDATE users
   SET commission_override_platform_fee_percent = 0
 WHERE commission_override_platform_fee_percent IS NOT NULL
   AND commission_override_platform_fee_percent > 0;

UPDATE users
   SET commission_override_expert_share_percent = 100
 WHERE commission_override_expert_share_percent IS NOT NULL
   AND commission_override_expert_share_percent < 100;
