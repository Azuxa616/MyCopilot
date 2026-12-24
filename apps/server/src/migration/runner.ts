import type Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 迁移文件首部指令：需要在事务外临时关闭 PRAGMA foreign_keys 才能执行安全表重建。
 * SQLite 在事务内切换 PRAGMA foreign_keys 无效，因此由 runner 在事务外统一托管。
 */
const DISABLE_FK_DIRECTIVE_RE = /^--\s*@pragma:\s*disable_foreign_keys\b/im;

interface ForeignKeyViolation {
  table: string;
  rowid: number;
  parent: string;
  fkid: number;
}

function assertForeignKeyIntegrity(db: Database.Database, file: string): void {
  const violations = db.pragma('foreign_key_check') as ForeignKeyViolation[];
  if (violations.length > 0) {
    throw new Error(
      `Migration ${file} failed PRAGMA foreign_key_check (${violations.length} violation(s)): ${JSON.stringify(violations)}`,
    );
  }
}

export function runMigrations(db: Database.Database, migrationsDir: string): void {
  db.exec(`CREATE TABLE IF NOT EXISTS applied_migrations (
    name TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`);

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied = db.prepare('SELECT name FROM applied_migrations').all() as { name: string }[];
  const appliedSet = new Set(applied.map((r) => r.name));

  for (const file of files) {
    if (appliedSet.has(file)) continue;

    const sql = readFileSync(join(migrationsDir, file), 'utf-8');
    const disableForeignKeys = DISABLE_FK_DIRECTIVE_RE.test(sql);

    if (disableForeignKeys) {
      // 必须在 BEGIN TRANSACTION 之前执行（事务内切换 PRAGMA foreign_keys 为 no-op）
      db.pragma('foreign_keys = OFF');
    }

    try {
      db.exec('BEGIN TRANSACTION');
      try {
        db.exec(sql);
        if (disableForeignKeys) {
          // 提交前先校验外键完整性，若表重建破坏了关联则原子回滚
          assertForeignKeyIntegrity(db, file);
        }
        db.prepare('INSERT INTO applied_migrations (name, applied_at) VALUES (?, ?)').run(
          file,
          Date.now(),
        );
        db.exec('COMMIT');
        console.log(`Migration ${file} applied`);
      } catch (err) {
        if (db.inTransaction) {
          db.exec('ROLLBACK');
        }
        console.error(`Migration ${file} failed:`, err);
        throw err;
      }
    } finally {
      if (disableForeignKeys) {
        // 无论迁移成功或失败，均保证在事务外恢复 PRAGMA foreign_keys = ON
        db.pragma('foreign_keys = ON');
      }
    }

    if (disableForeignKeys) {
      // 提交并恢复 PRAGMA foreign_keys = ON 后再次显式校验外键零损坏
      assertForeignKeyIntegrity(db, file);
    }
  }
}
