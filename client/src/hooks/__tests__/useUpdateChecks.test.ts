import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUpdateChecks } from '../useUpdateChecks';

const update = vi.fn(async () => {});
const registration: { update: typeof update; waiting?: object } = { update };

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
    value: { getRegistration: async () => registration },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete registration.waiting;
  document.head.innerHTML = '';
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

it.each([
  ['coming back to the app', () => document.dispatchEvent(new Event('visibilitychange'))],
  ['coming back online', () => window.dispatchEvent(new Event('online'))],
])(
  'offers a waiting update on %s, when the server could not be asked before',
  async (_when, back) => {
    vi.resetModules();
    const { useUpdateChecks: useChecks } = await import('../useUpdateChecks');
    const app = await import('../../lib/appUpdate');
    document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>';
    registration.waiting = {};
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetch.mockImplementation(async () => new Response('<script src="/assets/index-new.js">'));
    vi.stubGlobal('fetch', fetch);
    renderHook(() => useChecks());
    await app.noticeUpdate();
    expect(app.updateReady()).toBe(false);
    back();
    await waitFor(() => expect(app.updateReady()).toBe(true));
  },
);
