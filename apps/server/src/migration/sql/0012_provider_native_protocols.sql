-- @pragma: disable_foreign_keys(providers, models)
-- 0012: Safe foreign-key-preserving rebuild of providers table to support
-- native 'anthropic' and 'gemini' protocol adapters (Wave 2, Issue #23).
-- Executed by runner.ts with PRAGMA foreign_keys = OFF outside the transaction,
-- followed by PRAGMA foreign_keys = ON restoration and PRAGMA foreign_key_check.

CREATE TABLE providers_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('openai', 'ollama', 'anthropic', 'gemini')),
  base_url TEXT NOT NULL,
  api_key TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  preset_id TEXT,
  api_path_mode TEXT NOT NULL DEFAULT 'auto' CHECK (api_path_mode IN ('auto', 'exact')),
  extra_headers TEXT NOT NULL DEFAULT '{}'
);

INSERT INTO providers_new (
  id, name, type, base_url, api_key, enabled,
  created_at, updated_at, preset_id, api_path_mode, extra_headers
)
SELECT
  id, name, type, base_url, api_key, enabled,
  created_at, updated_at, preset_id, api_path_mode, extra_headers
FROM providers;

DROP TABLE providers;

ALTER TABLE providers_new RENAME TO providers;
