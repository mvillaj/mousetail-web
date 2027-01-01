import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { holdUnsaved } from './unsaved';

// Clerk's `getToken()` is async, so AuthProvider registers a getter once Clerk loads.
type TokenGetter = () => Promise<string | null>;

let tokenGetter: TokenGetter = async () => null;

export function setTokenGetter(fn: TokenGetter) {
  tokenGetter = fn;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    // The parsed error body, for callers that want more than `error`.
    public body: unknown = null,
  ) {
    super(message);
  }
}

// A proxy may answer with HTML; non-JSON is kept as text rather than thrown on.
function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// `RequestInit & { body?: any }` would narrow `body`, so omit it and re-add it as the JSON value.
export async function api<T = unknown>(
  path: string,
  init: Omit<RequestInit, 'body'> & { body?: unknown } = {},
): Promise<T> {
  const hasBody = init.body !== undefined;
  // A Blob (a photo) goes up as itself, typed by its own type; anything else as JSON.
  const blob = init.body instanceof Blob ? init.body : null;
  const method = (init.method ?? 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  // A reload would drop the answer to a save, or to a profile design that takes a while. Held before the
  // token, which can need a request of its own.
  const releaseUnsaved = isRead ? null : holdUnsaved();
  let res: Response;
  let text: string;
  try {
    const token = await tokenGetter();
    res = await fetch(`/api${path}`, {
      ...init,
      headers: {
        ...(hasBody
          ? { 'Content-Type': blob ? blob.type || 'application/octet-stream' : 'application/json' }
          : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
      body: blob ?? (hasBody ? JSON.stringify(init.body) : undefined),
    });
    text = await res.text();
  } finally {
    // Any non-read voids every remembered answer so no page draws stale data.
    if (!isRead) forgetAnswers();
    releaseUnsaved?.();
  }
  if (res.status === 204) return undefined as T;
  const data = parseBody(text);
  if (typeof data === 'string') {
    throw new ApiError(
      res.status,
      `The server sent back a page instead of an answer (${res.status}). Try again in a moment.`,
    );
  }
  const error = (data as { error?: unknown } | null)?.error;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof error === 'string' ? error : `Request failed (${res.status})`,
      data,
    );
  }
  return data as T;
}

// In memory only; sign-out drops it.
interface Prefetched {
  at: number;
  promise: Promise<unknown>;
  // Filled in once the request settles, so a page can draw it on first render.
  settled?: { data: unknown } | { error: string };
}

const prefetched = new Map<string, Prefetched>();

// Older than this and a prefetch no longer saves the page a request: its answer is drawn, then refreshed.
export const PREFETCH_TTL_MS = 10_000;

// Resolves once every answer is in, or has failed: a page that prefetches need not handle errors.
export async function prefetch(paths: readonly string[]): Promise<void> {
  const now = Date.now();
  for (const path of paths) {
    const existing = prefetched.get(path);
    if (existing && now - existing.at < PREFETCH_TTL_MS) continue;
    const since = generation;
    const entry: Prefetched = { at: now, promise: api(path) };
    entry.promise.then(
      (data) => {
        entry.settled = { data };
        remember(path, data, since);
      },
      (e: Error) => (entry.settled = { error: e.message }),
    );
    prefetched.set(path, entry);
  }
  await Promise.allSettled(paths.map((path) => prefetched.get(path)?.promise));
}

function clearPrefetched() {
  prefetched.clear();
}

// Per-path last answers so a revisited page draws at once and refreshes. Any write clears them all, and
// every prefetch with them: the one rule that can't miss a page.
const answers = new Map<string, unknown>();

// What each path last answered before a write voided it. Never served as the answer: a page MAY hold its
// layout with it while the new one is on its way.
const outdated = new Map<string, unknown>();

// A read only remembers its answer if no write happened while it was out.
let generation = 0;

function forgetAnswers() {
  generation += 1;
  for (const [path, data] of answers) outdated.set(path, data);
  answers.clear();
  clearPrefetched();
}

function remember(path: string, data: unknown, since: number) {
  if (since !== generation) return;
  answers.set(path, data);
  outdated.delete(path);
}

// For a page about to open on what a write just answered. Call it after the write, which forgets every answer.
export function rememberAnswer(path: string, data: unknown) {
  answers.set(path, data);
}

const recalled = (path: string | null) =>
  path && answers.has(path) ? { data: answers.get(path) } : undefined;

// Everything this module holds for the signed-in account. Sign-out calls it.
export function clearCache() {
  forgetAnswers();
  outdated.clear();
}

function peekPrefetched(path: string | null): Prefetched | undefined {
  if (!path) return undefined;
  const entry = prefetched.get(path);
  if (entry && Date.now() - entry.at < PREFETCH_TTL_MS) return entry;
  if (entry) prefetched.delete(path);
  return undefined;
}

// One use per prefetch: after the first load, a reload asks the server again.
function takePrefetched(path: string): Prefetched | undefined {
  const entry = peekPrefetched(path);
  prefetched.delete(path);
  return entry;
}

const settledData = (entry: Prefetched | undefined) =>
  entry?.settled && 'data' in entry.settled ? entry.settled.data : null;

const knownData = (path: string | null) =>
  recalled(path)?.data ?? settledData(peekPrefetched(path));

const outdatedData = (path: string | null) => (path ? (outdated.get(path) ?? null) : null);

// Remembered or already-prefetched data is on screen from the first render.
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(() => knownData(path) as T | null);
  const [before, setBefore] = useState<T | null>(() => outdatedData(path) as T | null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => Boolean(path) && data == null);
  const first = useRef(true);
  // Only the latest request may draw: an answer for a path the page has left is dropped.
  const latest = useRef(0);

  // A new path never draws the last path's answer or error, not even for one frame.
  const [shownPath, setShownPath] = useState(path);
  if (shownPath !== path) {
    const known = knownData(path) as T | null;
    setShownPath(path);
    setData(known);
    setBefore(outdatedData(path) as T | null);
    setError(null);
    setLoading(Boolean(path) && known == null);
  }

  const reload = async () => {
    const ticket = ++latest.current;
    if (!path) {
      setData(null);
      setLoading(false);
      return;
    }
    const since = generation;
    const ahead = first.current ? takePrefetched(path) : undefined;
    first.current = false;
    if (ahead?.settled && 'data' in ahead.settled) {
      // Already landed: on screen from the first render, so no loading flicker.
      setData(ahead.settled.data as T);
      setError(null);
      remember(path, ahead.settled.data, since);
      setLoading(false);
      return;
    }
    // A prefetch that failed is not the page's answer, however it ends: the page asks again.
    const pending = ahead && !ahead.settled ? ahead.promise.catch(() => api<T>(path)) : null;
    // Seen before: show it while refreshing; on failure it stays up.
    const known = recalled(path);
    if (known) {
      setData(known.data as T);
      setError(null);
    } else {
      setLoading(true);
    }
    try {
      const fresh = (await (pending ?? api<T>(path))) as T;
      remember(path, fresh, since);
      if (ticket !== latest.current) return;
      setData(fresh);
      setError(null);
    } catch (e) {
      if (ticket !== latest.current) return;
      if (!known) setError((e as Error).message);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  };

  const load = useEffectEvent(() => void reload());
  useEffect(() => load(), [path]);

  // Only while there is neither an answer nor a failure to show instead.
  const outdatedAnswer = data == null && error == null ? before : null;
  return { data, outdated: outdatedAnswer, error, loading, reload, setData };
}
