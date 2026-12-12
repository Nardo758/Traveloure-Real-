-- 467 (Market Builder P3): allow builder-authored hooks. The file seeder still deletes only
-- source = 'staff'. The constraint swap is idempotent and safe to run twice.

ALTER TABLE tile_hooks DROP CONSTRAINT IF EXISTS tile_hooks_source_check;
ALTER TABLE tile_hooks ADD CONSTRAINT tile_hooks_source_check
  CHECK (source IN ('staff', 'expert', 'market_builder'));
