import type { DatabaseSync } from 'node:sqlite';
import { announcementRefSchema } from '@brewlab/shared';

// Each returns false when the body doesn't hold an announcement id; nothing is written then.
export const saveSeenAnnouncement = (db: DatabaseSync, userId: string, body: unknown) =>
  moveForward(db, 'last_seen_announcement', userId, body);

export const savePresentedAnnouncement = (db: DatabaseSync, userId: string, body: unknown) =>
  moveForward(db, 'last_presented_announcement', userId, body);

// Never back: a device on an old cached build still reports an older announcement.
function moveForward(
  db: DatabaseSync,
  column: 'last_seen_announcement' | 'last_presented_announcement',
  userId: string,
  body: unknown,
): boolean {
  const parsed = announcementRefSchema.safeParse(body);
  if (!parsed.success) return false;
  const { id } = parsed.data;
  db.prepare(
    `UPDATE users SET ${column} = ? WHERE id = ? AND (${column} IS NULL OR ${column} < ?)`,
  ).run(id, userId, id);
  return true;
}
