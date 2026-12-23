import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { FellowApiError } from 'fellow-es1';
import { createLogger, requestLogger } from '../logger.ts';

interface LogLine {
  level: number;
  msg: string;
  userId?: string;
  req?: Record<string, unknown>;
  res?: { statusCode: number };
  err?: { message: string; stack: string };
}

let lines: LogLine[] = [];
const sink = new Writable({
  write(chunk, _encoding, done) {
    lines.push(JSON.parse(String(chunk)));
    done();
  },
});

let base = '';
let close: () => void;

before(async () => {
  const app = express();
  app.use(requestLogger(createLogger(sink)));
  app.use(express.json());
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/api/photos/broken', () => {
    throw new Error('photo unreadable');
  });
  app.get('/api/photos/:id', (_req, res) => {
    res.end();
  });
  app.get('/assets/app.js', (_req, res) => {
    res.end();
  });
  // Stands in for requireAuth, which sets userId after the request logger has run.
  app.post('/api/fellow/connect', (req, res) => {
    Object.assign(req, { userId: 'usr_test' });
    res.status(201).json({ ok: true });
  });
  const shots = express.Router();
  shots.get('/', (_req, res) => {
    res.json([]);
  });
  app.use('/api/shots', shots);
  app.get('/api/missing', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.get('/api/boom', () => {
    throw new Error('kaboom');
  });
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.err = err;
      res.status(500).json({ error: 'Something went wrong' });
    },
  );
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => close());

beforeEach(() => {
  lines = [];
});

// The line is written on 'finish', which can land after the client has its response.
async function waitForLines(count: number) {
  const deadline = Date.now() + 2000;
  while (lines.length < count && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.equal(lines.length, count);
}

test('logs one line per API request with method, URL, status and user', async () => {
  await fetch(`${base}/api/fellow/connect`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'a@example.com', password: 'hunter2' }),
  });
  await waitForLines(1);

  const [line] = lines;
  assert.equal(line.level, 30);
  assert.equal(line.userId, 'usr_test');
  assert.equal(line.req?.method, 'POST');
  assert.equal(line.req?.url, '/api/fellow/connect');
  assert.equal(line.res?.statusCode, 201);
});

test('never logs request headers or bodies', async () => {
  await fetch(`${base}/api/fellow/connect`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer secret-token',
      cookie: '__session=secret-cookie',
    },
    body: JSON.stringify({ email: 'a@example.com', password: 'hunter2' }),
  });
  await waitForLines(1);

  const written = JSON.stringify(lines);
  for (const secret of ['secret-token', 'secret-cookie', 'hunter2', 'a@example.com']) {
    assert.ok(!written.includes(secret), `log contains ${secret}`);
  }
});

test('never logs the body of a request that fails to parse', async () => {
  await fetch(`${base}/api/fellow/connect`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"email":"a@example.com","password":"hunter2"',
  });
  await waitForLines(1);

  assert.equal(lines[0].err?.message.includes('JSON'), true);
  assert.ok(!JSON.stringify(lines).includes('hunter2'), 'log contains the password');
});

test('never logs the body of a Fellow error, even as the cause of another', () => {
  const refused = new FellowApiError(503, '/v2/auth/refresh-token', { refreshToken: 'leaked' });
  const log = createLogger(sink);
  log.warn({ err: refused }, 'direct');
  log.warn({ err: new Error('Could not renew', { cause: refused }) }, 'wrapped');

  assert.equal(lines.length, 2);
  assert.match(lines[0].err?.message ?? '', /^Fellow API 503 on/);
  assert.ok(!JSON.stringify(lines).includes('leaked'), 'log contains the token');
});

test('skips health checks, photos and static files that succeed', async () => {
  await fetch(`${base}/api/health`);
  await fetch(`${base}/api/photos/abc`);
  await fetch(`${base}/assets/app.js`);
  // A logged request after them: once its line is in, theirs would have been too.
  await fetch(`${base}/api/missing`);
  await waitForLines(1);

  assert.equal(lines[0].req?.url, '/api/missing');
});

test('still logs a quiet route that fails', async () => {
  await fetch(`${base}/api/photos/broken`);
  await waitForLines(1);

  assert.equal(lines[0].level, 50);
  assert.equal(lines[0].err?.message, 'photo unreadable');
});

test('logs a request a router handles under its full URL', async () => {
  await fetch(`${base}/api/shots`);
  await waitForLines(1);

  assert.equal(lines[0].level, 30);
  assert.equal(lines[0].req?.url, '/api/shots');
});

test("uses Fly's request ID when there is one, and a unique one when not", async () => {
  await fetch(`${base}/api/shots`, { headers: { 'fly-request-id': 'fly-abc' } });
  await fetch(`${base}/api/shots`);
  await fetch(`${base}/api/shots`);
  await waitForLines(3);

  const [fly, first, second] = lines.map((line) => line.req?.id);
  assert.equal(fly, 'fly-abc');
  assert.match(String(first), /^[0-9a-f-]{36}$/);
  assert.notEqual(first, second);
});

test('logs a 4xx at warn', async () => {
  await fetch(`${base}/api/missing`);
  await waitForLines(1);

  assert.equal(lines[0]?.level, 40);
});

test('logs a thrown error at error level with its stack', async () => {
  await fetch(`${base}/api/boom`);
  await waitForLines(1);

  const [line] = lines;
  assert.equal(line.level, 50);
  assert.equal(line.res?.statusCode, 500);
  assert.equal(line.err?.message, 'kaboom');
  assert.match(line.err?.stack ?? '', /kaboom/);
});
