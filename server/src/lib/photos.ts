import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express, { type RequestHandler } from 'express';
import { inTransaction } from './db.ts';
import {
  deletePhotoObjects,
  getPhotoObject,
  putPhotoObject,
  type PhotoObject,
} from './photo-store.ts';

// The client already shrinks and re-encodes (dropping EXIF), so this limit only stops abuse.
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;

export type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp';

// Where a photo is served from. The id is unguessable; see 010_coffee_photos.sql.
// The bytes are in the photo store; see 015_shot_pour.sql and 016_coffee_photos_to_store.sql.
export const photoUrl = (photoId: string) => `/api/photos/${photoId}`;

// Judged by signature, never Content-Type, so the server can't be made to serve HTML or SVG.
export function sniffImage(b: Uint8Array): PhotoType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => b[i] === byte)
  ) {
    return 'image/png';
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const owns = (db: DatabaseSync, coffeeId: string, ownerId: string) =>
  Boolean(db.prepare('SELECT 1 FROM coffees WHERE id = ? AND owner_id = ?').get(coffeeId, ownerId));

// A photo's id is its URL and its key in the photo store.
const photoIdsOf = (db: DatabaseSync, coffeeId: string) =>
  (
    db.prepare('SELECT id FROM coffee_photos WHERE coffee_id = ?').all(coffeeId) as { id: string }[]
  ).map((r) => r.id);

// Rows and stored images go together; the store doesn't cascade (see photo-store.ts).
function dropPhotos(db: DatabaseSync, coffeeId: string) {
  deletePhotoObjects(db, photoIdsOf(db, coffeeId));
  db.prepare('DELETE FROM coffee_photos WHERE coffee_id = ?').run(coffeeId);
}

// False when the coffee isn't theirs, or isn't there.
export function setPhoto(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  photo: PhotoObject,
  now: string,
): boolean {
  if (!owns(db, coffeeId, ownerId)) return false;
  inTransaction(db, () => {
    dropPhotos(db, coffeeId);
    const photoId = randomUUID();
    putPhotoObject(db, photoId, photo);
    db.prepare('INSERT INTO coffee_photos (id, coffee_id, created_at) VALUES (?, ?, ?)').run(
      photoId,
      coffeeId,
      now,
    );
  });
  return true;
}

// Takes the photo off the owner's coffee. False when the coffee isn't theirs.
export function removePhoto(db: DatabaseSync, coffeeId: string, ownerId: string): boolean {
  if (!owns(db, coffeeId, ownerId)) return false;
  inTransaction(db, () => dropPhotos(db, coffeeId));
  return true;
}

// Deletes the owner's coffee and its photo. False when the coffee isn't theirs.
export function deleteCoffee(db: DatabaseSync, coffeeId: string, ownerId: string): boolean {
  if (!owns(db, coffeeId, ownerId)) return false;
  inTransaction(db, () => {
    dropPhotos(db, coffeeId);
    db.prepare('DELETE FROM coffees WHERE id = ?').run(coffeeId);
  });
  return true;
}

// Moves a photo to a fresh key, so its old URL stops working.
function rekey(db: DatabaseSync, oldId: string): string | null {
  const photo = getPhotoObject(db, oldId);
  if (!photo) return null;
  const newId = randomUUID();
  putPhotoObject(db, newId, photo);
  deletePhotoObjects(db, [oldId]);
  return newId;
}

// For a coffee going private: the old URL is all it takes to load the photo.
export function retirePhotoUrl(db: DatabaseSync, coffeeId: string) {
  inTransaction(db, () => {
    for (const oldId of photoIdsOf(db, coffeeId)) {
      const newId = rekey(db, oldId);
      if (newId) db.prepare('UPDATE coffee_photos SET id = ? WHERE id = ?').run(newId, oldId);
    }
  });
}

// A clone takes the bag's photo with it, under a new id of its own.
// Runs inside the clone's transaction, so it opens none of its own.
export function copyPhoto(db: DatabaseSync, fromCoffeeId: string, toCoffeeId: string, now: string) {
  for (const fromId of photoIdsOf(db, fromCoffeeId)) {
    const photo = getPhotoObject(db, fromId);
    if (!photo) continue;
    const photoId = randomUUID();
    putPhotoObject(db, photoId, photo);
    db.prepare('INSERT INTO coffee_photos (id, coffee_id, created_at) VALUES (?, ?, ?)').run(
      photoId,
      toCoffeeId,
      now,
    );
  }
}

const rawBody = express.raw({ type: () => true, limit: PHOTO_MAX_BYTES });

// Answers 413, 400 or 415 itself; the body is judged by signature (sniffImage).
export const readPhotoBody: RequestHandler[] = [
  (req, res, next) =>
    rawBody(req, res, (err?: { type?: string }) => {
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'That photo is too large. Try one under 3 MB.' });
        return;
      }
      next(err);
    }),
  (req, res, next) => {
    const bytes: unknown = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
      res.status(400).json({ error: 'Send the photo as the request body' });
      return;
    }
    const mime = sniffImage(bytes);
    if (!mime) {
      res.status(415).json({ error: 'That file is not a JPEG, PNG or WebP image' });
      return;
    }
    res.locals.photo = { mime, bytes };
    next();
  },
];

// No session: an <img> can't send the Bearer token, so the unguessable id is the permission.
export function servePhoto(db: DatabaseSync): RequestHandler {
  return (req, res) => {
    const photo = getPhotoObject(db, String(req.params.photoId));
    if (!photo) {
      res.status(404).json({ error: 'Photo not found' });
      return;
    }
    res.set({
      'Content-Type': photo.mime,
      // A replaced photo gets a new id; private so a removed photo doesn't live on in a shared cache.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(Buffer.from(photo.bytes));
  };
}
