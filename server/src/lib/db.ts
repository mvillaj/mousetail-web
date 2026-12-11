import { randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from './migrate.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.BREWLAB_DB ?? resolve(here, '../../data/brewlab.db');

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

runMigrations(db);

export function jsonCol<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const bool = (v: unknown) => Number(Boolean(v));
export const nowIso = () => new Date().toISOString();

// Commits when `work` returns and rolls back when it throws. Not reentrant: SQLite has no nested BEGIN.
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

let counter = 0;
// `<prefix>_<time><counter><random>`: base-36 time, 4-char counter, 5-char crypto tail so ids can't be guessed.
export function id(prefix: string): string {
  counter = (counter + 1) % 0xffff;
  const count = counter.toString(36).padStart(4, '0');
  const tail = randomInt(36 ** 5)
    .toString(36)
    .padStart(5, '0');
  return `${prefix}_${Date.now().toString(36)}${count}${tail}`;
}
