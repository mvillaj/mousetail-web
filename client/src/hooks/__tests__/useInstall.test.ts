import { act, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

function offer(prompt: () => Promise<unknown>) {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  act(() => void window.dispatchEvent(event));
  return event;
}

// A fresh module each time, as on a page load.
async function load(userAgent: string) {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
  vi.resetModules();
  const { useInstall } = await import('../useInstall');
  const { ToastProvider } = await import('../../components/Toast');
  return renderHook(() => useInstall(), { wrapper: ToastProvider }).result;
}

describe('useInstall', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('opens the browser’s own dialog once, then falls back to the steps', async () => {
    const hook = await load(ANDROID);
    const prompt = vi.fn().mockResolvedValue({ outcome: 'dismissed' });
    expect(offer(prompt).defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();

    await act(() => hook.current.install());
    expect(prompt).toHaveBeenCalledOnce();
    expect(hook.current.shownGuide).toBeNull();
    expect(hook.current.canInstall).toBe(true);

    await act(() => hook.current.install());
    expect(prompt).toHaveBeenCalledOnce();
    expect(hook.current.shownGuide).toBe('android');
    act(() => hook.current.closeGuide());
    expect(hook.current.shownGuide).toBeNull();
  });

  it('shows the steps when the browser refuses to open its dialog', async () => {
    const hook = await load(ANDROID);
    offer(() => Promise.reject(new Error('stale')));
    await act(() => hook.current.install());
    expect(hook.current.shownGuide).toBe('android');
  });

  it('says so when the browser refuses and there are no steps to show', async () => {
    const hook = await load(CHROME);
    offer(() => Promise.reject(new Error('stale')));
    await act(() => hook.current.install());
    expect(hook.current.shownGuide).toBeNull();
    expect(screen.getByText('Couldn’t open the install dialog')).toBeInTheDocument();
  });

  it('takes a double tap as one press', async () => {
    const hook = await load(ANDROID);
    let close = () => {};
    offer(() => new Promise<void>((done) => (close = done)));
    await act(async () => {
      const first = hook.current.install();
      await hook.current.install();
      close();
      await first;
    });
    expect(hook.current.shownGuide).toBeNull();
  });

  it('puts the steps away once the app is installed', async () => {
    const hook = await load(ANDROID);
    await act(() => hook.current.install());
    expect(hook.current.shownGuide).toBe('android');
    act(() => void window.dispatchEvent(new Event('appinstalled')));
    expect(hook.current.shownGuide).toBeNull();
  });

  it('does not take a missing offer to mean installed', async () => {
    expect((await load(SAFARI)).current.canInstall).toBe(true);
  });

  it('in desktop Chrome, waits for an offer, and goes once it is used', async () => {
    const hook = await load(CHROME);
    expect(hook.current.canInstall).toBe(false);
    offer(() => Promise.resolve());
    expect(hook.current.canInstall).toBe(true);
    await act(() => hook.current.install());
    expect(hook.current.canInstall).toBe(false);
    expect(hook.current.shownGuide).toBeNull();
  });

  it('remembers an install across loads, until the browser offers again', async () => {
    const hook = await load(CHROME);
    act(() => void window.dispatchEvent(new Event('appinstalled')));
    expect(hook.current.canInstall).toBe(false);

    const later = await load(CHROME);
    expect(later.current.canInstall).toBe(false);
    offer(() => Promise.resolve());
    expect(later.current.canInstall).toBe(true);
    expect(localStorage).toHaveLength(0);
  });

  it('is unavailable in the installed app', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(display-mode: standalone)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const hook = await load(CHROME);
    offer(() => Promise.resolve());
    expect(hook.current.canInstall).toBe(false);
  });
});
