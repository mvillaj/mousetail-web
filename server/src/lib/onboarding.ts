import type { DatabaseSync } from 'node:sqlite';

// Only the first call writes, so replaying the page never moves the date.
export function markOnboarded(db: DatabaseSync, userId: string, now: string) {
  db.prepare('UPDATE users SET onboarded_at = ? WHERE id = ? AND onboarded_at IS NULL').run(
    now,
    userId,
  );
}
