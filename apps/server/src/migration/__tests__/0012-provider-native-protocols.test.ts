import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '../runner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8');
const migrationsDir = join(__dirname, '..', 'sql');

describe('migration 0012 provider native protocols (foreign-key-safe rebuild)', () => {
  it('preserves providers, models, sessions, and messages under FK=ON, restores PRAGMA foreign_keys=1, passes foreign_key_check, and allows anthropic/gemini', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(schemaSql);
    db.exec(`CREATE TABLE applied_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`);

    // Apply 0001..0011 first to simulate an existing Wave 1 production database
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (file.startsWith('0012_')) break;
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      db.exec('BEGIN TRANSACTION');
      db.exec(sql);
      db.prepare('INSERT INTO applied_migrations (name, applied_at) VALUES (?, ?)').run(file, 1);
      db.exec('COMMIT');
    }

    // Seed existing relational data across providers → models → sessions → messages
    db.prepare(
      `INSERT INTO providers (
         id, name, type, base_url, api_key, enabled,
         preset_id, api_path_mode, extra_headers, created_at, updated_at
       )
       VALUES ('p-openai', 'OpenAI', 'openai', 'https://api.openai.com/v1', 'sk-keep-me', 1, 'openai', 'auto', '{"X-Test":"1"}', 100, 100)`,
    ).run();
    db.prepare(
      `INSERT INTO models (id, provider_id, name, display_name, enabled, sort_order, context_window, max_output_tokens, created_at, updated_at)
       VALUES ('m-gpt4o', 'p-openai', 'gpt-4o', 'GPT-4o', 1, 2, 128000, 16384, 101, 101)`,
    ).run();
    db.prepare(
      `INSERT INTO sessions (id, title, model_id, created_at, updated_at)
       VALUES ('s-1', 'Existing Chat', 'm-gpt4o', 102, 102)`,
    ).run();
    db.prepare(
      `INSERT INTO messages (id, session_id, role, content, status, created_at)
       VALUES ('msg-1', 's-1', 'user', 'Hello before migration', 'sent', 103)`,
    ).run();

    // Before 0012: anthropic/gemini must be rejected by old CHECK constraint
    expect(() => {
      db.prepare(
        `INSERT INTO providers (id, name, type, base_url, api_key, enabled, created_at, updated_at)
         VALUES ('p-pre', 'Anthropic', 'anthropic', 'https://api.anthropic.com', '', 1, 104, 104)`,
      ).run();
    }).toThrow(/CHECK constraint failed/);

    // Run full runner (applies 0012 with PRAGMA foreign_keys = OFF outside tx)
    runMigrations(db, migrationsDir);

    // PRAGMA foreign_keys MUST be restored to 1 and foreign_key_check MUST be clean
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);

    // All pre-existing rows & Wave 1 columns MUST survive intact (no cascade wipe!)
    const existingProvider = db
      .prepare('SELECT * FROM providers WHERE id = ?')
      .get('p-openai') as Record<string, unknown>;
    expect(existingProvider).toMatchObject({
      id: 'p-openai',
      name: 'OpenAI',
      type: 'openai',
      base_url: 'https://api.openai.com/v1',
      api_key: 'sk-keep-me',
      enabled: 1,
      preset_id: 'openai',
      api_path_mode: 'auto',
      extra_headers: '{"X-Test":"1"}',
    });

    const existingModel = db
      .prepare('SELECT id, provider_id, name, context_window FROM models WHERE id = ?')
      .get('m-gpt4o') as Record<string, unknown>;
    expect(existingModel).toEqual({
      id: 'm-gpt4o',
      provider_id: 'p-openai',
      name: 'gpt-4o',
      context_window: 128000,
    });

    const existingSession = db
      .prepare('SELECT id, model_id FROM sessions WHERE id = ?')
      .get('s-1') as Record<string, unknown>;
    expect(existingSession).toEqual({ id: 's-1', model_id: 'm-gpt4o' });

    const existingMsg = db
      .prepare('SELECT id, content FROM messages WHERE id = ?')
      .get('msg-1') as Record<string, unknown>;
    expect(existingMsg).toEqual({ id: 'msg-1', content: 'Hello before migration' });

    // New native protocols are now accepted
    db.prepare(
      `INSERT INTO providers (id, name, type, base_url, api_key, enabled, preset_id, api_path_mode, extra_headers, created_at, updated_at)
       VALUES ('p-ant', 'Anthropic', 'anthropic', 'https://api.anthropic.com', 'sk-ant', 1, 'anthropic', 'auto', '{}', 200, 200)`,
    ).run();
    db.prepare(
      `INSERT INTO providers (id, name, type, base_url, api_key, enabled, preset_id, api_path_mode, extra_headers, created_at, updated_at)
       VALUES ('p-gem', 'Gemini', 'gemini', 'https://generativelanguage.googleapis.com/v1beta', 'AIza', 1, 'gemini', 'auto', '{}', 201, 201)`,
    ).run();

    // Invalid protocol type is still rejected by CHECK constraint
    expect(() => {
      db.prepare(
        `INSERT INTO providers (id, name, type, base_url, api_key, enabled, created_at, updated_at)
         VALUES ('p-bad', 'Bad', 'cohere', 'https://api.cohere.ai', '', 1, 202, 202)`,
      ).run();
    }).toThrow(/CHECK constraint failed/);

    // ON DELETE CASCADE from providers -> models still functions after rebuild
    db.prepare(
      `INSERT INTO models (id, provider_id, name, enabled, created_at, updated_at)
       VALUES ('m-claude', 'p-ant', 'claude-sonnet-4-20250514', 1, 203, 203)`,
    ).run();
    db.prepare('DELETE FROM providers WHERE id = ?').run('p-ant');
    expect(db.prepare('SELECT id FROM models WHERE id = ?').get('m-claude')).toBeUndefined();
    expect(db.pragma('foreign_key_check')).toEqual([]);

    db.close();
  });

  it('restores PRAGMA foreign_keys = ON and rolls back when a disable_foreign_keys migration fails or breaks FK integrity', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'migration-fk-fail-'));
    try {
      // Case 1: SQL failure mid-migration
      writeFileSync(
        join(tmpDir, '9998_fk_syntax_fail.sql'),
        '-- @pragma: disable_foreign_keys\nCREATE TABLE tmp_x (id TEXT); SELECT FROM broken_syntax;',
      );
      const db1 = new Database(':memory:');
      db1.pragma('foreign_keys = ON');
      db1.exec(schemaSql);
      expect(() => runMigrations(db1, tmpDir)).toThrow();
      expect(db1.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(db1.inTransaction).toBe(false);
      db1.close();

      // Case 2: Migration drops parent row referenced by child → PRAGMA foreign_key_check aborts & rolls back
      const tmpDir2 = mkdtempSync(join(tmpdir(), 'migration-fk-violation-'));
      try {
        writeFileSync(
          join(tmpDir2, '9999_fk_violation.sql'),
          "-- @pragma: disable_foreign_keys\nDELETE FROM providers WHERE id = 'p1';",
        );
        const db2 = new Database(':memory:');
        db2.pragma('foreign_keys = ON');
        db2.exec(schemaSql);
        db2.prepare(
          `INSERT INTO providers (id, name, type, base_url, api_key, enabled, created_at, updated_at)
           VALUES ('p1', 'OpenAI', 'openai', 'https://api.openai.com/v1', '', 1, 1, 1)`,
        ).run();
        db2.prepare(
          `INSERT INTO models (id, provider_id, name, enabled, created_at, updated_at)
           VALUES ('m1', 'p1', 'gpt-4o', 1, 1, 1)`,
        ).run();

        expect(() => runMigrations(db2, tmpDir2)).toThrow(/foreign_key_check/);
        expect(db2.pragma('foreign_keys', { simple: true })).toBe(1);
        expect(db2.inTransaction).toBe(false);
        // Rollback preserved the parent row!
        expect(db2.prepare('SELECT id FROM providers WHERE id = ?').get('p1')).toEqual({ id: 'p1' });
        db2.close();
      } finally {
        rmSync(tmpDir2, { recursive: true, force: true });
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('does not fail migration 0012 when an unrelated table has a pre-existing orphaned foreign-key row, while still catching providers/models FK corruption', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(schemaSql);
    db.exec(`CREATE TABLE applied_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`);

    // Apply 0001..0011 first
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (file.startsWith('0012_')) break;
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      db.exec('BEGIN TRANSACTION');
      db.exec(sql);
      db.prepare('INSERT INTO applied_migrations (name, applied_at) VALUES (?, ?)').run(file, 1);
      db.exec('COMMIT');
    }

    // Seed valid provider + model, plus a historical orphaned row in an UNRELATED table (messages -> missing session)
    db.prepare(
      `INSERT INTO providers (id, name, type, base_url, api_key, enabled, created_at, updated_at)
       VALUES ('p1', 'OpenAI', 'openai', 'https://api.openai.com/v1', '', 1, 100, 100)`,
    ).run();
    db.prepare(
      `INSERT INTO models (id, provider_id, name, enabled, created_at, updated_at)
       VALUES ('m1', 'p1', 'gpt-4o', 1, 101, 101)`,
    ).run();

    db.pragma('foreign_keys = OFF');
    db.prepare(
      `INSERT INTO messages (id, session_id, role, content, status, created_at)
       VALUES ('orphan-msg', 'nonexistent-session', 'user', 'legacy orphan', 'sent', 102)`,
    ).run();
    db.pragma('foreign_keys = ON');

    // Confirm unrelated orphan exists globally before 0012
    const globalPreViolations = db.pragma('foreign_key_check') as Array<{ table: string }>;
    expect(globalPreViolations.some((v) => v.table === 'messages')).toBe(true);

    // Migration 0012 MUST succeed without being blocked by unrelated historical orphans
    runMigrations(db, migrationsDir);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('foreign_key_check("providers")')).toEqual([]);
    expect(db.pragma('foreign_key_check("models")')).toEqual([]);

    // Now verify that a scoped providers/models migration introducing FK corruption IS still caught
    const tmpDir = mkdtempSync(join(tmpdir(), 'migration-scoped-fk-fail-'));
    try {
      writeFileSync(
        join(tmpDir, '9999_corrupt_provider.sql'),
        "-- @pragma: disable_foreign_keys(providers, models)\nDELETE FROM providers WHERE id = 'p1';",
      );
      expect(() => runMigrations(db, tmpDir)).toThrow(/foreign_key_check/);
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(db.prepare('SELECT id FROM providers WHERE id = ?').get('p1')).toEqual({ id: 'p1' });
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    db.close();
  });
});
