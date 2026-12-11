import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import express from 'express';

// rows.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { coffeeFor, ownCoffee, shelfOf } = await import('../coffees.ts');
const {
  PHOTO_MAX_BYTES,
  copyPhoto,
  deleteCoffee,
  readPhotoBody,
  removePhoto,
  retirePhotoUrl,
  servePhoto,
  setPhoto,
  sniffImage,
} = await import('../photos.ts');
const { getPhotoObject, putPhotoObject } = await import('../photo-store.ts');
const readPhoto = getPhotoObject;

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  for (const user of ['usr_me', 'usr_them']) {
    db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
      user,
      `${user}@example.com`,
      user,
      '2026-01-01',
    );
  }
  const add = (id: string, owner: string) =>
    db
      .prepare(
        'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, 1, ?)',
      )
      .run(id, owner, id, 'Roaster', '2026-01-01');
  add('cof_mine', 'usr_me');
  add('cof_theirs', 'usr_them');
  return db;
}

const idOf = (url: string | null) => url?.split('/').pop() ?? '';

test('recognises JPEG, PNG and WebP by their bytes, and nothing else', () => {
  assert.equal(sniffImage(JPEG), 'image/jpeg');
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(WEBP), 'image/webp');
  assert.equal(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  assert.equal(sniffImage(new TextEncoder().encode('<!doctype html>')), null);
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8])), null);
  assert.equal(sniffImage(new Uint8Array()), null);
});

test('a coffee has no photo until its owner sets one, then reads back with its URL', () => {
  const db = bench();
  assert.equal(ownCoffee(db, 'cof_mine').photoUrl, null);
  assert.equal(
    setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/jpeg', bytes: JPEG }, 'now'),
    true,
  );
  const url = shelfOf(db, 'usr_me')[0].photoUrl;
  assert.match(url ?? '', /^\/api\/photos\/[0-9a-f-]{36}$/);
  assert.equal(coffeeFor(db, 'cof_mine', 'usr_them')?.photoUrl, url);
  const photo = readPhoto(db, idOf(url));
  assert.equal(photo?.mime, 'image/jpeg');
  assert.deepEqual(new Uint8Array(photo!.bytes), JPEG);
});

test('replacing a photo gives it a new URL and retires the old one', () => {
  const db = bench();
  setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/jpeg', bytes: JPEG }, 'now');
  const first = ownCoffee(db, 'cof_mine').photoUrl;
  setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/png', bytes: PNG }, 'later');
  const second = ownCoffee(db, 'cof_mine').photoUrl;
  assert.notEqual(second, first);
  assert.equal(readPhoto(db, idOf(first)), null);
  assert.equal(readPhoto(db, idOf(second))?.mime, 'image/png');
});

test("nobody can set or remove a photo on someone else's coffee", () => {
  const db = bench();
  setPhoto(db, 'cof_theirs', 'usr_them', { mime: 'image/jpeg', bytes: JPEG }, 'now');
  const url = ownCoffee(db, 'cof_theirs').photoUrl;
  assert.equal(setPhoto(db, 'cof_theirs', 'usr_me', { mime: 'image/png', bytes: PNG }, 'x'), false);
  assert.equal(removePhoto(db, 'cof_theirs', 'usr_me'), false);
  assert.equal(
    setPhoto(db, 'cof_missing', 'usr_me', { mime: 'image/png', bytes: PNG }, 'x'),
    false,
  );
  assert.equal(ownCoffee(db, 'cof_theirs').photoUrl, url);
});

test('removing the photo, or the coffee, takes the image with it', () => {
  const db = bench();
  setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/jpeg', bytes: JPEG }, 'now');
  const url = ownCoffee(db, 'cof_mine').photoUrl;
  assert.equal(removePhoto(db, 'cof_mine', 'usr_me'), true);
  assert.equal(ownCoffee(db, 'cof_mine').photoUrl, null);
  assert.equal(readPhoto(db, idOf(url)), null);

  setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/jpeg', bytes: JPEG }, 'now');
  const again = ownCoffee(db, 'cof_mine').photoUrl;
  assert.equal(deleteCoffee(db, 'cof_mine', 'usr_them'), false);
  assert.equal(deleteCoffee(db, 'cof_mine', 'usr_me'), true);
  assert.equal(readPhoto(db, idOf(again)), null);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM photo_blobs').get() as { n: number }).n, 0);
});

test('a clone gets its own copy of the photo, which outlives the original', () => {
  const db = bench();
  setPhoto(db, 'cof_theirs', 'usr_them', { mime: 'image/webp', bytes: WEBP }, 'now');
  db.prepare(
    "INSERT INTO coffees (id, owner_id, name, roaster, created_at) VALUES ('cof_clone', 'usr_me', 'c', 'r', 'now')",
  ).run();
  copyPhoto(db, 'cof_theirs', 'cof_clone', 'now');
  const original = ownCoffee(db, 'cof_theirs').photoUrl;
  const copy = ownCoffee(db, 'cof_clone').photoUrl;
  assert.ok(copy);
  assert.notEqual(copy, original);
  removePhoto(db, 'cof_theirs', 'usr_them');
  assert.equal(readPhoto(db, idOf(copy))?.mime, 'image/webp');

  copyPhoto(db, 'cof_mine', 'cof_clone', 'now');
  assert.equal(ownCoffee(db, 'cof_clone').photoUrl, copy);
});

test('retiring a photo URL keeps the photo but kills the old link', () => {
  const db = bench();
  setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/jpeg', bytes: JPEG }, 'now');
  const before = ownCoffee(db, 'cof_mine').photoUrl;
  retirePhotoUrl(db, 'cof_mine');
  const after = ownCoffee(db, 'cof_mine').photoUrl;
  assert.ok(after);
  assert.notEqual(after, before);
  assert.equal(readPhoto(db, idOf(before)), null);
  assert.deepEqual(new Uint8Array(readPhoto(db, idOf(after))!.bytes), JPEG);
  retirePhotoUrl(db, 'cof_theirs');
  assert.equal(ownCoffee(db, 'cof_theirs').photoUrl, null);
});

describe('over HTTP', () => {
  const db = bench();
  let base = '';
  let close = () => {};

  before(async () => {
    const app = express();
    // Same JSON parser index.ts runs ahead of every route.
    app.use(express.json({ limit: '1mb' }));
    app.put('/upload', ...readPhotoBody, (_req, res) => {
      res.json({ mime: res.locals.photo.mime, size: res.locals.photo.bytes.length });
    });
    app.get('/api/photos/:photoId', servePhoto(db));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((done) => server.once('listening', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => server.close();
  });
  after(() => close());

  const upload = (body: Uint8Array | string, type = 'image/webp') =>
    fetch(`${base}/upload`, { method: 'PUT', headers: { 'Content-Type': type }, body });

  test('takes an image by its bytes, whatever the Content-Type claims', async () => {
    const res = await upload(JPEG, 'application/octet-stream');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { mime: 'image/jpeg', size: JPEG.length });
  });

  test('an empty body is a 400', async () => {
    const res = await upload(new Uint8Array());
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as { error: string }).error, /request body/);
  });

  test('anything but JPEG, PNG or WebP is a 415, even labelled as an image', async () => {
    const res = await upload('<svg onload=alert(1)>', 'image/svg+xml');
    assert.equal(res.status, 415);
  });

  test('over 3 MB is a 413 with a message a person can act on', async () => {
    const big = new Uint8Array(PHOTO_MAX_BYTES + 1);
    big.set(JPEG);
    const res = await upload(big);
    assert.equal(res.status, 413);
    assert.match(((await res.json()) as { error: string }).error, /under 3 MB/);
  });

  test('serves a photo as its own type, cached for good and never sniffed', async () => {
    setPhoto(db, 'cof_mine', 'usr_me', { mime: 'image/png', bytes: PNG }, 'now');
    const res = await fetch(`${base}${ownCoffee(db, 'cof_mine').photoUrl}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('cache-control'), 'private, max-age=31536000, immutable');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG);
  });

  test('serves a photo kept in the photo store, such as a shot photo', async () => {
    putPhotoObject(db, 'pic_cup', { mime: 'image/webp', bytes: WEBP });
    const res = await fetch(`${base}/api/photos/pic_cup`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/webp');
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), WEBP);
  });

  test('an unknown or retired photo id is a 404', async () => {
    const res = await fetch(`${base}/api/photos/00000000-0000-0000-0000-000000000000`);
    assert.equal(res.status, 404);
  });
});
