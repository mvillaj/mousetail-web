import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useEntrance } from '../useEntrance';

const entrance = (...contents: (string | null)[]) => {
  const [first, ...later] = contents;
  const { result, rerender } = renderHook(({ content }) => useEntrance(content), {
    initialProps: { content: first },
  });
  return [result.current, ...later.map((content) => (rerender({ content }), result.current))];
};

describe('useEntrance', () => {
  it('reveals what the page waited for', () => {
    expect(entrance(null, 'a')).toEqual([undefined, 'reveal']);
  });

  it('leaves what was there from the start still', () => {
    expect(entrance('a', 'a')).toEqual([undefined, undefined]);
  });

  it('updates in place what was there and changed', () => {
    expect(entrance('a', 'b')).toEqual([undefined, 'update']);
  });

  it('gives what comes in with its surface no entrance of its own, only what changes after', () => {
    const { result, rerender } = renderHook(
      ({ content, surface }) => useEntrance(content, surface),
      { initialProps: { content: null as string | null, surface: false } },
    );
    rerender({ content: 'a', surface: true });
    expect(result.current).toBeUndefined();
    rerender({ content: 'b', surface: true });
    expect(result.current).toBe('update');
  });
});
