import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUpdateChecks } from '../useUpdateChecks';

const update = vi.fn(async () => {});

async function comeBackAfter(minutes: number) {
  vi.setSystemTime(Date.now() + minutes * 60 * 1000);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  update.mockReset();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ update }) },
  });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

it('looks for a release on coming back, at most once an hour', async () => {
  renderHook(() => useUpdateChecks());
  await comeBackAfter(10);
  expect(update).not.toHaveBeenCalled();
  await comeBackAfter(60);
  expect(update).toHaveBeenCalledTimes(1);
  await comeBackAfter(10);
  expect(update).toHaveBeenCalledTimes(1);
});

it('tries again on the next return when a check fails', async () => {
  update.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  renderHook(() => useUpdateChecks());
  await comeBackAfter(61);
  await comeBackAfter(1);
  expect(update).toHaveBeenCalledTimes(2);
});
