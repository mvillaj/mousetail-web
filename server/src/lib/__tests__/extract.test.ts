import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type { CoffeeExtraction } from '@brewlab/shared';
import { extractCoffee, readExtraction } from '../extract.ts';

const BAG: CoffeeExtraction = {
  name: 'Peru',
  roaster: 'Onyx',
  origin: 'Peru',
  region: null,
  producer: null,
  varietal: null,
  process: 'washed',
  roastLevel: null,
  altitudeMasl: 1800,
  roastDate: '2026-12-01',
  tastingNotes: ['cocoa'],
  notFound: ['region'],
  derived: [],
};
const NOTHING: CoffeeExtraction = {
  ...BAG,
  name: '',
  roaster: '',
  origin: null,
  process: null,
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
};

function extractionOf(kind: 'text' | 'photo', answer: unknown): CoffeeExtraction {
  const out = readExtraction(kind, answer);
  assert.ok(out.ok);
  return out.extraction;
}

test('a real roast date is kept', () => {
  assert.equal(extractionOf('photo', BAG).roastDate, '2026-12-01');
  assert.deepEqual(extractionOf('photo', BAG).notFound, ['region']);
});

test('a roast date that is impossible, ahead of today or not a day counts as not stated', () => {
  const nextWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  for (const roastDate of ['2026-02-31', nextWeek, '03/04/26', 'December']) {
    const x = extractionOf('photo', { ...BAG, roastDate });
    assert.equal(x.roastDate, null, roastDate);
    assert.deepEqual(x.notFound, ['region', 'roastDate'], roastDate);
  }
});

test('a missing roast date is reported for a photo, not for a page that never has one', () => {
  const answer = { ...BAG, roastDate: null, notFound: ['roastDate'] };
  assert.deepEqual(extractionOf('photo', answer).notFound, ['roastDate']);
  assert.deepEqual(extractionOf('text', answer).notFound, []);
});

test('a photo with nothing to read is an error, but the back of a bag is not', () => {
  const nothing = readExtraction('photo', NOTHING);
  assert.ok(!nothing.ok);
  assert.match(nothing.error, /Couldn't find coffee details/);
  assert.equal(extractionOf('photo', { ...NOTHING, region: 'Cajamarca' }).region, 'Cajamarca');
});

test('an answer that is not a coffee is an error', () => {
  assert.equal(readExtraction('photo', null).ok, false);
  assert.equal(readExtraction('text', { name: 'Peru' }).ok, false);
});

// A stand-in for the API, so the real SDK builds the request and parses the answer.
describe('the request', () => {
  let sent: { system: string; messages: { content: unknown }[] };
  const saved = { ...process.env };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      sent = JSON.parse(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-test',
          content: [{ type: 'text', text: JSON.stringify(BAG) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
      );
    });
  });

  before(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    process.env.ANTHROPIC_API_KEY = 'test';
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => {
    process.env = saved;
    server.close();
  });

  test('a photo goes up as an image with its own type, and the usage comes back', async () => {
    const out = await extractCoffee({
      kind: 'photo',
      mime: 'image/webp',
      bytes: new Uint8Array([1, 2, 3]),
    });
    assert.ok(out.ok);
    assert.equal(out.extraction.name, 'Peru');
    assert.equal(out.model, 'claude-test');
    assert.equal(out.usage?.input_tokens, 10);
    assert.deepEqual((sent.messages[0].content as unknown[])[0], {
      type: 'image',
      source: { type: 'base64', media_type: 'image/webp', data: 'AQID' },
    });
    assert.match(sent.system, /photo of a coffee bag/);
  });

  test('text still goes up as text', async () => {
    await extractCoffee({ kind: 'text', text: 'Product: Peru' });
    assert.equal(sent.messages[0].content, 'Product: Peru');
    assert.match(sent.system, /"Product:" line/);
  });
});
