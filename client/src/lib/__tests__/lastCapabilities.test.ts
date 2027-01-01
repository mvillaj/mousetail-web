import { afterEach, describe, expect, it } from 'vitest';
import { forgetCapabilities, lastCapabilities, rememberCapabilities } from '../lastCapabilities';

const NONE = { profiling: 'none', cloud: null };
const ES1 = { profiling: 'pressure', cloud: 'fellow' } as const;

afterEach(() => localStorage.clear());

describe('lastCapabilities', () => {
  it('gives back what was remembered, until it is forgotten', () => {
    expect(lastCapabilities('ada')).toEqual(NONE);
    rememberCapabilities('ada', ES1);
    expect(lastCapabilities('ada')).toEqual(ES1);
    forgetCapabilities();
    expect(lastCapabilities('ada')).toEqual(NONE);
  });

  it('never gives one account what another could do, nor anyone unknown', () => {
    rememberCapabilities('ada', ES1);
    expect(lastCapabilities('grace')).toEqual(NONE);
    expect(lastCapabilities(null)).toEqual(NONE);
  });

  it.each(['not json', '7', '{"accountId":"ada","profiling":"steam","cloud":"other"}'])(
    'reads %s as no machine',
    (saved) => {
      localStorage.setItem('brewlab.capabilities', saved);
      expect(lastCapabilities('ada')).toEqual(NONE);
    },
  );
});
