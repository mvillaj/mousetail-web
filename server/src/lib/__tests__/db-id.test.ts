import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// db opens the database on import; keep it off the real file.
process.env.BREWLAB_DB = ':memory:';
const { id } = await import('../db.ts');

const NOW = Date.UTC(2026, 11, 2);

test('an id is prefix, time, a 4-character counter and a 5-character tail', () => {
  const now = mock.method(Date, 'now', () => NOW);
  try {
    const time = NOW.toString(36);
    for (let i = 0; i < 2000; i++) {
      const value = id('usr');
      assert.equal(value.length, 'usr_'.length + time.length + 4 + 5, value);
      assert.ok(value.startsWith(`usr_${time}`), value);
      assert.match(value.slice(-5), /^[0-9a-z]{5}$/);
    }
  } finally {
    now.mock.restore();
  }
});

test('the tail does not come from Math.random', () => {
  // With Math.random pinned, a tail drawn from it would be the same every time.
  const random = mock.method(Math, 'random', () => 0.5);
  try {
    const tails = new Set(Array.from({ length: 200 }, () => id('shot').slice(-5)));
    assert.ok(tails.size > 150, `only ${tails.size} distinct tails`);
  } finally {
    random.mock.restore();
  }
});

test('ids do not repeat', () => {
  const seen = new Set(Array.from({ length: 5000 }, () => id('shot')));
  assert.equal(seen.size, 5000);
});
