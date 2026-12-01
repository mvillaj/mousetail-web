import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express, { type RequestHandler } from 'express';

/**
 * Bag photos, for routes/coffees.ts and routes/photos.ts. The client shrinks a
 * photo to PHOTO_MAX_EDGE and re-encodes it before upload (which also drops
 * EXIF, location included), so this limit is only there to stop abuse.
 */
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;

export type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Where a photo is served from. The id is unguessable; see 010_coffee_photos.sql. */
export const photoUrl = (photoId: string) => `/api/photos/${photoId}`;

/**
 * What the bytes are, by their signature. The Content-Type header is the
 * uploader's claim and is never trusted: anything that isn't one of these
 * three is refused, so the server can't be made to serve HTML or SVG.
 */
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

/**
 * Gives the owner's coffee this photo, replacing any it had. False when the
 * coffee isn't theirs, or isn't there.
 */
export function setPhoto(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  photo: { mime: PhotoType; bytes: Uint8Array },
  now: string,
): boolean {
  if (!owns(db, coffeeId, ownerId)) return false;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM coffee_photos WHERE coffee_id = ?').run(coffeeId);
    db.prepare(
      'INSERT INTO coffee_photos (id, coffee_id, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(randomUUID(), coffeeId, photo.mime, photo.bytes, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

/** Takes the photo off the owner's coffee. False when the coffee isn't theirs. */
export function removePhoto(db: DatabaseSync, coffeeId: string, ownerId: string): boolean {
  if (!owns(db, coffeeId, ownerId)) return false;
  db.prepare('DELETE FROM coffee_photos WHERE coffee_id = ?').run(coffeeId);
  return true;
}

/**
 * Moves the coffee's photo to a new id, so the old URL stops working. For a
 * coffee going private: anyone who saw it on Explore may still have the old
 * URL, and the id is all it takes to load it.
 */
export function retirePhotoUrl(db: DatabaseSync, coffeeId: string) {
  db.prepare('UPDATE coffee_photos SET id = ? WHERE coffee_id = ?').run(randomUUID(), coffeeId);
}

/** A clone takes the bag's photo with it, under a new id of its own. */
export function copyPhoto(db: DatabaseSync, fromCoffeeId: string, toCoffeeId: string, now: string) {
  db.prepare(
    `INSERT INTO coffee_photos (id, coffee_id, mime, bytes, created_at)
     SELECT ?, ?, mime, bytes, ? FROM coffee_photos WHERE coffee_id = ?`,
  ).run(randomUUID(), toCoffeeId, now, fromCoffeeId);
}

export function readPhoto(
  db: DatabaseSync,
  photoId: string,
): { mime: PhotoType; bytes: Uint8Array } | null {
  const row = db.prepare('SELECT mime, bytes FROM coffee_photos WHERE id = ?').get(photoId) as
    { mime: PhotoType; bytes: Uint8Array } | undefined;
  return row ?? null;
}

const rawBody = express.raw({ type: () => true, limit: PHOTO_MAX_BYTES });

/**
 * Reads an uploaded photo off the request into res.locals.photo, or answers
 * 413, 400 or 415 itself. Whatever the Content-Type says, the body is read as
 * bytes and judged by its signature (sniffImage).
 */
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

/**
 * GET /api/photos/:photoId. No session needed: an <img> can't send the Bearer
 * token, and the unguessable id is the permission (see 010_coffee_photos.sql).
 */
export function servePhoto(db: DatabaseSync): RequestHandler {
  return (req, res) => {
    const photo = readPhoto(db, String(req.params.photoId));
    if (!photo) {
      res.status(404).json({ error: 'Photo not found' });
      return;
    }
    res.set({
      'Content-Type': photo.mime,
      // A replaced photo gets a new id, so this URL never changes what it shows.
      // Private: a removed photo shouldn't live on in a shared cache.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(Buffer.from(photo.bytes));
  };
}
