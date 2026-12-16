import type { Suggestion } from '@brewlab/shared';
import { describe, expect, it } from 'vitest';
import { baristaLine } from '../coach';

const suggestion = (over: Partial<Suggestion>): Suggestion => ({
  direction: 'hold',
  steps: 0,
  headline: '',
  reason: '',
  confidence: 'medium',
  ...over,
});

const grind = { grindKnown: true };

describe('baristaLine', () => {
  it('pluralises grind steps', () => {
    expect(baristaLine(suggestion({ direction: 'finer', steps: 1 }), grind)).toBe(
      'Grind 1 step finer',
    );
    expect(baristaLine(suggestion({ direction: 'coarser', steps: 3 }), grind)).toBe(
      'Grind 3 steps coarser',
    );
  });

  it('carries the ratio target over from the shared headline', () => {
    const s = suggestion({ direction: 'more-yield', headline: 'Pull longer — try 1:2.4' });
    expect(baristaLine(s, grind)).toBe('Let it run to 1:2.4');
    expect(baristaLine({ ...s, direction: 'less-yield' }, grind)).toBe('Stop it at 1:2.4');
  });

  it('falls back to plain words when the headline has no ratio', () => {
    expect(baristaLine(suggestion({ direction: 'more-yield' }), grind)).toBe(
      'Let it run a little longer',
    );
    expect(baristaLine(suggestion({ direction: 'less-yield' }), grind)).toBe(
      'Stop it a little sooner',
    );
  });

  it('drops the ratio when the target is shown beside the line', () => {
    const s = suggestion({ direction: 'less-yield', headline: 'Cut it shorter — try 1:1.2' });
    expect(baristaLine(s, { grindKnown: true, withRatio: false })).toBe('Stop it a little sooner');
  });

  it('keeps the recipe, not a grind, when the shot recorded no grind', () => {
    const hold = suggestion({ confidence: 'high' });
    expect(baristaLine(hold, { grindKnown: false })).toBe('Keep this recipe');
    expect(baristaLine({ ...hold, confidence: 'low' }, { grindKnown: false })).toBe(
      'Keep it, and taste the next one',
    );
    expect(baristaLine(suggestion({ direction: 'finer', steps: 1 }), { grindKnown: false })).toBe(
      'Grind 1 step finer',
    );
  });

  it('hedges a hold when confidence is low', () => {
    expect(baristaLine(suggestion({ confidence: 'high' }), grind)).toBe('Keep this grind');
    expect(baristaLine(suggestion({ confidence: 'low' }), grind)).toBe(
      'Keep it, and taste the next one',
    );
  });
});
