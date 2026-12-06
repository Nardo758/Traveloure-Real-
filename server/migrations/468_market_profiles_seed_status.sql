-- 468 (Market Builder P3 fix): correct local databases that applied the first 465, which marked
-- all eight markets live. On a fresh database this matches no rows. Additive and re-runnable.
UPDATE market_profiles SET status = 'building'
WHERE market_slug <> 'kyoto' AND status = 'live' AND created_by IS NULL AND updated_at = created_at;
