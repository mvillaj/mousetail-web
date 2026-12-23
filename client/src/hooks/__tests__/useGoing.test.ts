import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useGoing } from '../useGoing';

it('keeps the link tapped until the browser goes back', () => {
  const { result } = renderHook(() => useGoing());
  expect(result.current[0]).toBeNull();
  act(() => result.current[1]('/grinders'));
  expect(result.current[0]).toBe('/grinders');
  act(() => window.dispatchEvent(new PopStateEvent('popstate')));
  expect(result.current[0]).toBeNull();
});
