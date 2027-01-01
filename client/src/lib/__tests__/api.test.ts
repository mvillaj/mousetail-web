import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  api,
  ApiError,
  clearCache,
  prefetch,
  PREFETCH_TTL_MS,
  setTokenGetter,
  useApi,
} from '../api';

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

function mockFetch(res: Response) {
  const fn = vi.fn().mockResolvedValue(res);
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setTokenGetter(async () => null);
});

describe('api', () => {
  it('prefixes /api and parses JSON', async () => {
    const fetch = mockFetch(respond(200, { ok: true }));
    await expect(api('/coffees')).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith('/api/coffees', expect.anything());
  });

  it('sends the bearer token once one is registered', async () => {
    const fetch = mockFetch(respond(200, {}));
    setTokenGetter(async () => 'tok_123');
    await api('/me');
    expect(fetch.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer tok_123' });
  });

  it('omits Authorization when signed out', async () => {
    const fetch = mockFetch(respond(200, {}));
    await api('/me');
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });

  it('JSON-encodes a body and sets the content type', async () => {
    const fetch = mockFetch(respond(201, { id: 1 }));
    await api('/shots', { method: 'POST', body: { doseG: 18 } });
    const init = fetch.mock.calls[0][1];
    expect(init.body).toBe('{"doseG":18}');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('sends a Blob as itself, typed by its own type', async () => {
    const fetch = mockFetch(respond(200, {}));
    const photo = new Blob(['bytes'], { type: 'image/webp' });
    await api('/coffees/cof_1/photo', { method: 'PUT', body: photo });
    const init = fetch.mock.calls[0][1];
    expect(init.body).toBe(photo);
    expect(init.headers['Content-Type']).toBe('image/webp');
  });

  it('resolves undefined for 204 No Content', async () => {
    mockFetch(respond(204));
    await expect(api('/shots/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it("throws ApiError with the server's message and status", async () => {
    mockFetch(respond(422, { error: 'Dose must be positive' }));
    const err = await api('/shots').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, message: 'Dose must be positive' });
  });

  it('keeps the whole error body on the ApiError', async () => {
    mockFetch(respond(424, { error: 'Fellow said no', raw: { statusCode: 400 } }));
    const err = await api('/fellow/push/p1', { method: 'POST', body: {} }).catch((e) => e);
    expect(err).toMatchObject({ body: { error: 'Fellow said no', raw: { statusCode: 400 } } });
  });

  it('turns an HTML error page from a proxy into a sentence, not a JSON parse error', async () => {
    mockFetch(new Response('<!DOCTYPE html><title>502 Bad Gateway</title>', { status: 502 }));
    const err = await api('/fellow/push/p1').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 502,
      message: 'The server sent back a page instead of an answer (502). Try again in a moment.',
    });
  });

  it('falls back to a generic message when the error body is empty', async () => {
    mockFetch(respond(500));
    await expect(api('/shots')).rejects.toThrow('Request failed (500)');
  });
});

// Started alongside /auth/me so the dashboard isn't a round trip behind the shell.
describe('prefetch', () => {
  // A fresh Response per call: a body can only be read once.
  function serve(initial: unknown) {
    const state = { body: initial };
    const fn = vi.fn(async () => respond(200, state.body));
    vi.stubGlobal('fetch', fn);
    return Object.assign(fn, { answer: (b: unknown) => (state.body = b) });
  }

  afterEach(() => {
    clearCache();
    vi.useRealTimers();
  });

  it('hands a page the prefetched answer for its first load, without asking again', async () => {
    const fetch = serve([{ id: 'shot_1' }]);
    prefetch(['/shots']);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    // Let the response settle so the first render can use it.
    await new Promise((r) => setTimeout(r, 0));

    const { result } = renderHook(() => useApi<{ id: string }[]>('/shots'));
    expect(result.current.data).toEqual([{ id: 'shot_1' }]);
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('waits on a prefetch still in flight rather than sending a second request', async () => {
    let answer!: (r: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((r) => (answer = r)));
    vi.stubGlobal('fetch', fetch);
    prefetch(['/shots']);

    const { result } = renderHook(() => useApi<number[]>('/shots'));
    expect(result.current.data).toBeNull();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    answer(respond(200, [1]));
    await waitFor(() => expect(result.current.data).toEqual([1]));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses a prefetch once: a reload asks the server again', async () => {
    const fetch = serve([1]);
    prefetch(['/shots']);
    const { result } = renderHook(() => useApi<number[]>('/shots'));
    await waitFor(() => expect(result.current.data).toEqual([1]));
    fetch.answer([1, 2]);
    await act(() => result.current.reload());
    expect(result.current.data).toEqual([1, 2]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('draws a prefetch that has gone stale, then shows the fresh answer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetch = serve(['old']);
    prefetch(['/shots']);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    vi.setSystemTime(Date.now() + PREFETCH_TTL_MS + 1);
    fetch.answer(['new']);
    const { result } = renderHook(() => useApi<string[]>('/shots'));
    expect(result.current.data).toEqual(['old']);
    await waitFor(() => expect(result.current.data).toEqual(['new']));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('drops everything on clear, so the next account never sees the last one’s answers', async () => {
    const fetch = serve(['theirs']);
    prefetch(['/shots']);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    clearCache();
    fetch.answer(['mine']);
    const { result } = renderHook(() => useApi<string[]>('/shots'));
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data).toEqual(['mine']));
  });

  it('asks again when a prefetch failed, rather than showing its error', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(respond(500, { error: 'Blip' }));
    vi.stubGlobal('fetch', fetch);
    prefetch(['/shots']);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    fetch.mockResolvedValueOnce(respond(200, [1]));
    const { result } = renderHook(() => useApi<number[]>('/shots'));
    await waitFor(() => expect(result.current.data).toEqual([1]));
    expect(result.current.error).toBeNull();
  });

  it('asks again when a prefetch still in flight fails', async () => {
    let fail!: (r: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((r) => (fail = r)));
    vi.stubGlobal('fetch', fetch);
    prefetch(['/shots']);
    const { result } = renderHook(() => useApi<number[]>('/shots'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fetch.mockResolvedValueOnce(respond(200, [1]));
    fail(respond(500, { error: 'Blip' }));
    await waitFor(() => expect(result.current.data).toEqual([1]));
    expect(result.current.error).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('drops a prefetch on any write, so a page never draws what the write changed', async () => {
    const fetch = serve({ name: 'Before' });
    prefetch(['/coffees/cof_1']);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await api('/coffees/cof_1', { method: 'PUT', body: { name: 'After' } });
    fetch.answer({ name: 'After' });
    const { result } = renderHook(() => useApi<{ name: string }>('/coffees/cof_1'));
    await waitFor(() => expect(result.current.data).toEqual({ name: 'After' }));
  });
});

// A page you come back to draws what it showed last, then refreshes.
describe('remembered answers', () => {
  // Answers per path; a fresh Response per call. Writes answer 204.
  function server(routes: Record<string, unknown>) {
    const state = { routes, failing: false, holding: false, held: [] as (() => void)[] };
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      if (state.failing) throw new TypeError('Failed to fetch');
      if (init?.method && init.method !== 'GET') return respond(204);
      // The body is read now, so a held read answers with what was true when it left.
      const body = state.routes[url.replace(/^\/api/, '')];
      if (state.holding) await new Promise<void>((r) => state.held.push(r));
      return respond(200, body);
    });
    vi.stubGlobal('fetch', fn);
    return Object.assign(fn, {
      answer: (path: string, body: unknown) => (state.routes[path] = body),
      fail: () => (state.failing = true),
      // Holds later reads until the returned function lets them all go.
      hold: () => {
        state.holding = true;
        return () => {
          state.holding = false;
          state.held.splice(0).forEach((go) => go());
        };
      },
    });
  }

  async function visit<T>(path: string) {
    const page = renderHook(() => useApi<T>(path));
    await waitFor(() => expect(page.result.current.loading).toBe(false));
    return page;
  }

  it('draws the last answer at once on a revisit, then shows the fresh one', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    (await visit('/coffees')).unmount();

    fetch.answer('/coffees', ['Kenya', 'Peru']);
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    expect(result.current.data).toEqual(['Kenya']);
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.data).toEqual(['Kenya', 'Peru']));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the last answer up when the refresh fails, rather than an error', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    (await visit('/coffees')).unmount();

    fetch.fail();
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual(['Kenya']);
    expect(result.current.error).toBeNull();
  });

  it('draws a remembered answer when a page switches back to a path', async () => {
    server({ '/shots?coffeeId=a': ['a1'], '/shots?coffeeId=b': ['b1'] });
    const { result, rerender } = renderHook(({ path }) => useApi<string[]>(path), {
      initialProps: { path: '/shots?coffeeId=a' },
    });
    await waitFor(() => expect(result.current.data).toEqual(['a1']));
    rerender({ path: '/shots?coffeeId=b' });
    await waitFor(() => expect(result.current.data).toEqual(['b1']));

    rerender({ path: '/shots?coffeeId=a' });
    await waitFor(() => expect(result.current.data).toEqual(['a1']));
    expect(result.current.loading).toBe(false);
  });

  it("never draws the last path's answer while a new path loads", async () => {
    const fetch = server({ '/shots?coffeeId=a': [], '/shots?coffeeId=b': ['b1'] });
    const { result, rerender } = renderHook(({ path }) => useApi<string[]>(path), {
      initialProps: { path: '/shots?coffeeId=a' },
    });
    await waitFor(() => expect(result.current.data).toEqual([]));

    const release = fetch.hold();
    rerender({ path: '/shots?coffeeId=b' });
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
    release();
    await waitFor(() => expect(result.current.data).toEqual(['b1']));
  });

  it('shows the error for a new path rather than the last path’s answer', async () => {
    const fetch = server({ '/shots?coffeeId=a': ['a1'] });
    const { result, rerender } = renderHook(({ path }) => useApi<string[]>(path), {
      initialProps: { path: '/shots?coffeeId=a' },
    });
    await waitFor(() => expect(result.current.data).toEqual(['a1']));

    fetch.fail();
    rerender({ path: '/shots?coffeeId=b' });
    await waitFor(() => expect(result.current.error).toBe('Failed to fetch'));
    expect(result.current.data).toBeNull();
  });

  it('drops a slow answer for a path the page has already left', async () => {
    // Each read waits until its own path is answered.
    const waiting = new Map<string, (r: Response) => void>();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => new Promise<Response>((r) => waiting.set(url, r))),
    );
    const answer = (url: string, body: unknown) => {
      const go = waiting.get(url);
      if (!go) throw new Error(`No read out for ${url}`);
      go(respond(200, body));
    };
    const { result, rerender } = renderHook(({ path }) => useApi<string[]>(path), {
      initialProps: { path: '/shots?coffeeId=a' },
    });
    await vi.waitFor(() => expect(waiting.has('/api/shots?coffeeId=a')).toBe(true));
    rerender({ path: '/shots?coffeeId=b' });
    await vi.waitFor(() => expect(waiting.has('/api/shots?coffeeId=b')).toBe(true));

    answer('/api/shots?coffeeId=b', ['b1']);
    await waitFor(() => expect(result.current.data).toEqual(['b1']));
    answer('/api/shots?coffeeId=a', ['a1']);
    // Long enough for the late answer to be read and drawn, were it going to be.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(result.current.data).toEqual(['b1']);
    expect(result.current.loading).toBe(false);
  });

  it('forgets everything after a write, so nothing from before it is drawn', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    (await visit('/coffees')).unmount();

    await api('/coffees/kenya', { method: 'DELETE' });
    fetch.answer('/coffees', []);
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it('offers what a write voided as outdated, apart from the answer, until the new one lands', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    const first = await visit('/coffees');
    expect(first.result.current.outdated).toBeNull();
    first.unmount();

    await api('/coffees', { method: 'POST', body: {} });
    fetch.answer('/coffees', ['Kenya', 'Brazil']);
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    expect(result.current).toMatchObject({ data: null, outdated: ['Kenya'], loading: true });
    await waitFor(() => expect(result.current.data).toEqual(['Kenya', 'Brazil']));
    expect(result.current.outdated).toBeNull();
  });

  it('gives way from outdated to the error when the new answer fails', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    (await visit('/coffees')).unmount();
    await api('/coffees', { method: 'POST', body: {} });
    fetch.fail();
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    await waitFor(() => expect(result.current.error).toBe('Failed to fetch'));
    expect(result.current.outdated).toBeNull();
  });

  it('forgets even when the write fails', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    (await visit('/coffees')).unmount();

    fetch.fail();
    await expect(api('/coffees', { method: 'POST', body: {} })).rejects.toThrow();
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    expect(result.current.data).toBeNull();
  });

  it('does not remember a read that was out while a write landed', async () => {
    const fetch = server({ '/coffees': ['Kenya'] });
    const release = fetch.hold();
    const page = renderHook(() => useApi<string[]>('/coffees'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

    // The write goes straight through; the read it raced is still out.
    const write = api('/coffees/kenya', { method: 'DELETE' });
    release();
    await write;
    await waitFor(() => expect(page.result.current.data).toEqual(['Kenya']));
    page.unmount();

    fetch.answer('/coffees', []);
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it('drops everything on clear, so the next account never sees the last one’s answers', async () => {
    const fetch = server({ '/coffees': ['theirs'] });
    (await visit('/coffees')).unmount();

    clearCache();
    fetch.answer('/coffees', ['mine']);
    const { result } = renderHook(() => useApi<string[]>('/coffees'));
    expect(result.current.data).toBeNull();
    expect(result.current.outdated).toBeNull();
    await waitFor(() => expect(result.current.data).toEqual(['mine']));
  });
});
