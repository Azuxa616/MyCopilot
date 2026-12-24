import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8');
const migrationsDir = join(__dirname, '..', 'sql');

describe('migration 0011 provider workbench upgrade', () => {
  it('upgrades without DROP TABLE, deduplicates (provider_id, name), re-points sessions, and enforces unique index under FK=ON', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(schemaSql);
    db.exec(`CREATE TABLE applied_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`);

    // Apply migrations 0001..0010 first to simulate an existing production DB
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (file.startsWith('0011_')) break;
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      db.exec('BEGIN TRANSACTION');
      db.exec(sql);
      db.prepare('INSERT INTO applied_migrations (name, applied_at) VALUES (?, ?)').run(file, 1);
      db.exec('COMMIT');
    }

    // Seed a provider with duplicate models and sessions pointing to duplicate rows
    db.prepare(
      `INSERT INTO providers (id, name, type, base_url, api_key, enabled, created_at, updated_at)
       VALUES ('p1', 'OpenAI', 'openai', 'https://api.openai.com/v1', 'sk-secret', 1, 100, 100)`,
    ).run();

    // Canonical survivor should be m-enabled-early (enabled=1, created_at=100)
    db.prepare(
      `INSERT INTO models (id, provider_id, name, display_name, enabled, created_at, updated_at)
       VALUES ('m-disabled', 'p1', 'gpt-4o', 'Disabled Copy', 0, 50, 50)`,
    ).run();
    db.prepare(
      `INSERT INTO models (id, provider_id, name, display_name, enabled, created_at, updated_at)
       VALUES ('m-enabled-early', 'p1', 'gpt-4o', 'Primary GPT-4o', 1, 100, 100)`,
    ).run();
    db.prepare(
      `INSERT INTO models (id, provider_id, name, display_name, enabled, created_at, updated_at)
       VALUES ('m-enabled-late', 'p1', 'gpt-4o', 'Duplicate Copy', 1, 200, 200)`,
    ).run();

    // Session pointing to duplicate row that will be deleted
    db.prepare(
      `INSERT INTO sessions (id, title, model_id, created_at, updated_at)
       VALUES ('s-dup', 'Chat with duplicate', 'm-enabled-late', 300, 300)`,
    ).run();
    db.prepare(
      `INSERT INTO sessions (id, title, model_id, created_at, updated_at)
       VALUES ('s-dis', 'Chat with disabled duplicate', 'm-disabled', 301, 301)`,
    ).run();

    // Apply 0011 inside a transaction with PRAGMA foreign_keys = ON (matches runner.ts)
    const migrationSql = readFileSync(join(migrationsDir, '0011_provider_workbench_upgrade.sql'), 'utf-8');
    db.exec('BEGIN TRANSACTION');
    db.exec(migrationSql);
    db.exec('COMMIT');

    // Verify new columns on providers and models
    const providerCols = (db.prepare('PRAGMA table_info(providers)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    expect(providerCols).toEqual(
      expect.arrayContaining(['preset_id', 'api_path_mode', 'extra_headers']),
    );

    const modelCols = (db.prepare('PRAGMA table_info(models)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    expect(modelCols).toEqual(
      expect.arrayContaining(['sort_order', 'context_window', 'max_output_tokens']),
    );

    // Provider row preserved intact with safe defaults
    const providerRow = db.prepare('SELECT * FROM providers WHERE id = ?').get('p1') as {
      api_path_mode: string;
      extra_headers: string;
      preset_id: string | null;
    };
    expect(providerRow.api_path_mode).toBe('auto');
    expect(providerRow.extra_headers).toBe('{}');
    expect(providerRow.preset_id).toBeNull();

    // Duplicates removed; canonical survivor kept
    const remainingModels = db
      .prepare("SELECT id FROM models WHERE provider_id = 'p1' AND name = 'gpt-4o'")
      .all() as Array<{ id: string }>;
    expect(remainingModels).toEqual([{ id: 'm-enabled-early' }]);

    // Both sessions were re-pointed to canonical survivor (NOT null!)
    const sDup = db.prepare('SELECT model_id FROM sessions WHERE id = ?').get('s-dup') as {
      model_id: string | null;
    };
    const sDis = db.prepare('SELECT model_id FROM sessions WHERE id = ?').get('s-dis') as {
      model_id: string | null;
    };
    expect(sDup.model_id).toBe('m-enabled-early');
    expect(sDis.model_id).toBe('m-enabled-early');

    // Unique index blocks subsequent duplicate inserts
    expect(() => {
      db.prepare(
        `INSERT INTO models (id, provider_id, name, enabled, created_at, updated_at)
         VALUES ('m-new-dup', 'p1', 'gpt-4o', 1, 400, 400)`,
      ).run();
    }).toThrow(/UNIQUE constraint failed/);

    db.close();
  });
});
