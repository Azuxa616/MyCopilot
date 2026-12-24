import type Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 迁移文件首部指令：需要在事务外临时关闭 PRAGMA foreign_keys 才能执行安全表重建。
 * 支持可选表范围 `-- @pragma: disable_foreign_keys(providers, models)`，
 * 避免全库无参 foreign_key_check 被无关表的历史孤立行永久阻塞。
 */
const DISABLE_FK_DIRECTIVE_RE = /^--\s*@pragma:\s*disable_foreign_keys(?:\s*\(([^)]*)\))?\s*$/im;
const SAFE_SQL_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface ForeignKeyViolation {
  table: string;
  rowid: number;
  parent: string;
  fkid: number;
}

function parseDisableFkDirective(sql: string): { enabled: boolean; tables: string[] } {
  const match = DISABLE_FK_DIRECTIVE_RE.exec(sql);
  if (!match) {
    return { enabled: false, tables: [] };
  }
  const rawTables = match[1]?.trim();
  if (!rawTables) {
    return { enabled: true, tables: [] };
  }
  const tables = rawTables
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  for (const table of tables) {
    if (!SAFE_SQL_IDENTIFIER_RE.test(table)) {
      throw new Error(`Invalid table name in disable_foreign_keys directive: "${table}"`);
    }
  }
  return { enabled: true, tables };
}

function collectForeignKeyViolations(
  db: Database.Database,
  tables: readonly string[],
): ForeignKeyViolation[] {
  if (tables.length === 0) {
    return db.pragma('foreign_key_check') as ForeignKeyViolation[];
  }
  const violations: ForeignKeyViolation[] = [];
  for (const table of tables) {
    const rows = db.pragma(`foreign_key_check("${table}")`) as ForeignKeyViolation[];
    violations.push(...rows);
  }
  return violations;
}

function violationKey(v: ForeignKeyViolation): string {
  return `${v.table}:${v.rowid}:${v.parent}:${v.fkid}`;
}

function assertForeignKeyIntegrity(
  db: Database.Database,
  file: string,
  tables: readonly string[],
  baselineKeys: ReadonlySet<string>,
): void {
  const violations = collectForeignKeyViolations(db, tables);
  const introduced = violations.filter((v) => !baselineKeys.has(violationKey(v)));
  if (introduced.length > 0) {
    throw new Error(
      `Migration ${file} failed PRAGMA foreign_key_check (${introduced.length} violation(s)): ${JSON.stringify(introduced)}`,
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
    const fkDirective = parseDisableFkDirective(sql);
    const disableForeignKeys = fkDirective.enabled;

    // 迁移前记录基线违规集合（仅在受检表范围或全库内比对新增违规，防止无关历史孤立行永久阻塞迁移）
    const baselineKeys = disableForeignKeys
      ? new Set(collectForeignKeyViolations(db, fkDirective.tables).map(violationKey))
      : new Set<string>();

    if (disableForeignKeys) {
      // 必须在 BEGIN TRANSACTION 之前执行（事务内切换 PRAGMA foreign_keys 为 no-op）
      db.pragma('foreign_keys = OFF');
    }

    try {
      db.exec('BEGIN TRANSACTION');
      try {
        db.exec(sql);
        if (disableForeignKeys) {
          // 提交前先校验受影响表的外键完整性，若表重建破坏了关联则原子回滚
          assertForeignKeyIntegrity(db, file, fkDirective.tables, baselineKeys);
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
      // 提交并恢复 PRAGMA foreign_keys = ON 后再次显式校验受影响表外键零新增损坏
      assertForeignKeyIntegrity(db, file, fkDirective.tables, baselineKeys);
    }
  }
}
