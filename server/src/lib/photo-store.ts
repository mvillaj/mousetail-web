import type { DatabaseSync } from 'node:sqlite';
import type { PhotoType } from './photos.ts';

// The only code that touches photo bytes. It behaves like a bucket so it can become one:
// see 015_shot_pour.sql. Nothing here cascades; callers MUST delete what they remove.

export interface PhotoObject {
  mime: PhotoType;
  bytes: Uint8Array;
}

export function putPhotoObject(db: DatabaseSync, key: string, photo: PhotoObject) {
  db.prepare('INSERT OR REPLACE INTO photo_blobs (id, mime, bytes) VALUES (?, ?, ?)').run(
    key,
    photo.mime,
    photo.bytes,
  );
}

export function getPhotoObject(db: DatabaseSync, key: string): PhotoObject | null {
  const row = db.prepare('SELECT mime, bytes FROM photo_blobs WHERE id = ?').get(key) as
    { mime: PhotoType; bytes: Uint8Array } | undefined;
  return row ?? null;
}

export function deletePhotoObjects(db: DatabaseSync, keys: string[]) {
  const remove = db.prepare('DELETE FROM photo_blobs WHERE id = ?');
  for (const key of keys) remove.run(key);
}
