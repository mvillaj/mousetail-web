import assert from 'node:assert/strict';
import { test } from 'node:test';

// ai-budget opens the database on import; keep it off the real file.
process.env.BREWLAB_DB = ':memory:';
const { costOf } = await import('../ai-budget.ts');

/**
 * The daily caps are only as good as this arithmetic. The prices are per model,
 * so a model change that forgets the table shows up here as a wrong total.
 */
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('prices one million of each token kind at claude-sonnet-5-5 rates', () => {
  close(costOf({ input_tokens: 1e6 }), 2);
  close(costOf({ output_tokens: 1e6 }), 10);
  close(costOf({ cache_read_input_tokens: 1e6 }), 0.1);
});

test('the worst-case profile call stays near the bound the cap comment promises', () => {
  // 8000 output tokens is the route's max_tokens; input is a short coffee and curve.
  close(costOf({ input_tokens: 1500, output_tokens: 8000 }), 0.083);
});

test('missing or null counts are treated as zero', () => {
  close(costOf({ input_tokens: null, output_tokens: undefined }), 0);
});
