import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setTokenGetter } from '../api';
import { hasUnsavedWork, holdUnsaved } from '../unsaved';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('hasUnsavedWork', () => {
  it('is false on a page nobody has touched', () => {
    document.body.innerHTML = '<form><input /></form>';
    expect(hasUnsavedWork()).toBe(false);
  });

  it('counts an edited field until its form leaves the page', () => {
    document.body.innerHTML = '<form><input /></form>';
    document.querySelector('input')?.dispatchEvent(new Event('input', { bubbles: true }));
    expect(hasUnsavedWork()).toBe(true);
    document.querySelector('form')?.remove();
    expect(hasUnsavedWork()).toBe(false);
  });

  it('counts an open dialog', () => {
    document.body.innerHTML = '<div role="dialog"></div>';
    expect(hasUnsavedWork()).toBe(true);
  });

  it('counts every hold until each is released, once', () => {
    const first = holdUnsaved();
    const second = holdUnsaved();
    first();
    first();
    expect(hasUnsavedWork()).toBe(true);
    second();
    expect(hasUnsavedWork()).toBe(false);
  });

  it('counts a save while its sign-in token is still loading, and lets go if that fails', async () => {
    let fail = (_reason: Error) => {};
    setTokenGetter(() => new Promise((_resolve, reject) => (fail = reject)));
    const saving = api('/coffees/1', { method: 'PATCH', body: {} });
    expect(hasUnsavedWork()).toBe(true);
    fail(new Error('Signed out'));
    await expect(saving).rejects.toThrow('Signed out');
    expect(hasUnsavedWork()).toBe(false);
    setTokenGetter(async () => null);
  });

  it.each([
    ['POST', true],
    ['GET', false],
  ])('while a %s is in flight, is %s', async (method, expected) => {
    let answer = (_: Response) => {};
    const fetchStub = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    vi.stubGlobal('fetch', fetchStub);
    const request = api('/shots', { method });
    await vi.waitFor(() => expect(fetchStub).toHaveBeenCalled());
    expect(hasUnsavedWork()).toBe(expected);
    answer(new Response('{}'));
    await request;
    expect(hasUnsavedWork()).toBe(false);
  });

  it('holds until the whole answer has arrived, not just its headers', async () => {
    let finish = () => {};
    const body = new ReadableStream({
      start(controller) {
        finish = () => {
          controller.enqueue(new TextEncoder().encode('{"ok":true}'));
          controller.close();
        };
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
    const request = api('/ai/suggest-profile/cof_1', { method: 'POST' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(hasUnsavedWork()).toBe(true);
    finish();
    await expect(request).resolves.toEqual({ ok: true });
    expect(hasUnsavedWork()).toBe(false);
  });

  it('lets go of a save that fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(api('/shots', { method: 'POST' })).rejects.toThrow('offline');
    expect(hasUnsavedWork()).toBe(false);
  });
});
