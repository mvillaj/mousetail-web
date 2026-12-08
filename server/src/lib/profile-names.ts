import type { DatabaseSync } from 'node:sqlite';
import { sameProfileName } from '@brewlab/shared';

// Names the user's other profiles already use.
export function profileNamesOf(db: DatabaseSync, userId: string, exceptId?: string): string[] {
  const rows = db
    .prepare('SELECT name FROM brew_profiles WHERE user_id = ? AND id != ?')
    .all(userId, exceptId ?? '') as { name: string }[];
  return rows.map((r) => r.name);
}

// The refusal for a name already in use, or null when it is free.
export function nameTakenError(
  db: DatabaseSync,
  userId: string,
  name: string,
  exceptId?: string,
): string | null {
  return profileNamesOf(db, userId, exceptId).some((n) => sameProfileName(n, name))
    ? `You already have a profile named “${name.trim()}”.`
    : null;
}
