import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import express from 'express';
import { serveClient } from '../static.ts';

let base = '';
let dist = '';
let close = () => {};

before(async () => {
  dist = mkdtempSync(join(tmpdir(), 'brewlab-dist-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>shell</title>');
  writeFileSync(join(dist, 'sw.js'), 'self.addEventListener("fetch", () => {});');
  writeFileSync(join(dist, 'manifest.webmanifest'), '{"name":"Mousetail"}');
  writeFileSync(join(dist, 'assets', 'index-abc123.js'), 'console.log(1)');
  writeFileSync(join(dist, 'assets', 'index-abc123.js.br'), brotliCompressSync('console.log(1)'));
  writeFileSync(join(dist, 'assets', 'plain-def456.js'), 'console.log(2)');

  const app = express();
  serveClient(app, dist);
  app.use((_req, res) => res.status(404).json({ error: 'not found' }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  rmSync(dist, { recursive: true, force: true });
});

test('the service worker always revalidates, so clients pick up new builds', async () => {
  const res = await fetch(`${base}/sw.js`);
  assert.equal(res.status, 200);
  // private keeps it out of Cloudflare, which would rewrite a bare no-cache.
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
});

test('the manifest revalidates and carries its own media type', async () => {
  const res = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.match(res.headers.get('content-type') ?? '', /^application\/manifest\+json/);
});

test('fingerprinted assets are cached for good', async () => {
  const res = await fetch(`${base}/assets/index-abc123.js`);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});

test('a browser that takes Brotli gets the file compressed at build time', async () => {
  const res = await fetch(`${base}/assets/index-abc123.js`, {
    headers: { 'accept-encoding': 'gzip, deflate, br' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-encoding'), 'br');
  assert.match(res.headers.get('content-type') ?? '', /^(text|application)\/javascript/);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.match(res.headers.get('vary') ?? '', /accept-encoding/i);
  // fetch decodes it; the bytes on disk are the .br file.
  assert.equal(await res.text(), 'console.log(1)');
});

test('a browser without Brotli gets the plain file', async () => {
  const res = await fetch(`${base}/assets/index-abc123.js`, {
    headers: { 'accept-encoding': 'gzip' },
  });
  assert.equal(res.headers.get('content-encoding'), null);
  assert.match(res.headers.get('vary') ?? '', /accept-encoding/i);
  assert.equal(await res.text(), 'console.log(1)');
});

test('an asset built without a .br is served plain', async () => {
  const res = await fetch(`${base}/assets/plain-def456.js`, {
    headers: { 'accept-encoding': 'br' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-encoding'), null);
  assert.equal(await res.text(), 'console.log(2)');
});

test('a .br file is never reachable outside /assets', async () => {
  const res = await fetch(`${base}/assets/..%2Findex.html`, {
    headers: { 'accept-encoding': 'br' },
  });
  assert.notEqual(res.headers.get('content-encoding'), 'br');
});

test('assets are rate limited, compressed or plain', async () => {
  for (const encoding of ['br', 'gzip']) {
    const res = await fetch(`${base}/assets/index-abc123.js`, {
      headers: { 'accept-encoding': encoding },
    });
    assert.match(res.headers.get('ratelimit-policy') ?? '', /^\d+;w=900/);
  }
});

test('deep links get the shell, never a cached copy of it', async () => {
  const res = await fetch(`${base}/shots`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.match(await res.text(), /<title>shell<\/title>/);
});

test('a missing worker script is a 404, not the shell served as script', async () => {
  rmSync(join(dist, 'sw.js'));
  const res = await fetch(`${base}/sw.js`);
  assert.equal(res.status, 404);
  writeFileSync(join(dist, 'sw.js'), '');
});

test('a missing asset is a 404, so a removed page chunk fails to load instead of running the shell', async () => {
  const res = await fetch(`${base}/assets/Coffees-gone.js`);
  assert.equal(res.status, 404);
  // A deploy can add the file a moment later.
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('unknown API paths fall through to the JSON 404', async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not found' });
});
