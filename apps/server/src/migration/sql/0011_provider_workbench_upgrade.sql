-- 0011: Non-destructive upgrade for Provider Workbench (Wave 1, Issue #22)
-- NOTE: db/index.ts sets PRAGMA foreign_keys = ON and runner.ts runs inside a
-- transaction (where PRAGMA foreign_keys = OFF is a no-op). Therefore NEVER
-- DROP TABLE providers here; use incremental ALTER TABLE + deterministic dedup.

ALTER TABLE providers ADD COLUMN preset_id TEXT;
ALTER TABLE providers ADD COLUMN api_path_mode TEXT NOT NULL DEFAULT 'auto' CHECK (api_path_mode IN ('auto', 'exact'));
ALTER TABLE providers ADD COLUMN extra_headers TEXT NOT NULL DEFAULT '{}';

ALTER TABLE models ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE models ADD COLUMN context_window INTEGER;
ALTER TABLE models ADD COLUMN max_output_tokens INTEGER;

-- Deterministically re-point any sessions referencing duplicate (provider_id, name)
-- model rows to the surviving canonical row before deleting duplicates.
UPDATE sessions
SET model_id = (
  SELECT keep.id
  FROM models dup
  JOIN models keep
    ON keep.provider_id = dup.provider_id
   AND keep.name = dup.name
  WHERE dup.id = sessions.model_id
  ORDER BY keep.enabled DESC, keep.created_at ASC, keep.id ASC
  LIMIT 1
)
WHERE model_id IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM models dup
    WHERE dup.id = sessions.model_id
      AND dup.id != (
        SELECT keep.id
        FROM models keep
        WHERE keep.provider_id = dup.provider_id
          AND keep.name = dup.name
        ORDER BY keep.enabled DESC, keep.created_at ASC, keep.id ASC
        LIMIT 1
      )
  );

DELETE FROM models
WHERE id != (
  SELECT keep.id
  FROM models keep
  WHERE keep.provider_id = models.provider_id
    AND keep.name = models.name
  ORDER BY keep.enabled DESC, keep.created_at ASC, keep.id ASC
  LIMIT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_models_provider_name ON models(provider_id, name);
