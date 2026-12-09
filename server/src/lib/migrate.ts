import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from './logger.ts';

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = process.env.BREWLAB_MIGRATIONS ?? resolve(here, '../../migrations');

// Applies pending .sql files in order, one transaction each. No down-migrations or locking: a single writer owns the file.
export function runMigrations(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: string }[]).map(
      (r) => r.version,
    ),
  );

  const pending = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .filter((f) => !applied.has(f));

  if (pending.length === 0) return;

  for (const file of pending) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        file,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
      logger.info({ file }, 'Applied migration');
    } catch (err) {
      db.exec('ROLLBACK');
      // Refuse to serve a half-migrated database.
      throw new Error(`Migration ${file} failed, rolled back: ${(err as Error).message}`);
    }
  }
}
