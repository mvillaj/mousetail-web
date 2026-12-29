import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noticeUpdate, openInNewBuild, trackOpening, updateNow, updateReady } from '../appUpdate';
import { holdUnsaved, isDiscarding } from '../unsaved';

const shell = (entry: string) => `<script type="module" src="/assets/${entry}"></script>`;
const serve = (answer: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(answer));
const serveBuild = (entry: string) => serve(async () => new Response(shell(entry)));

const setVisibility = (state: DocumentVisibilityState) =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });

beforeEach(() => {
  document.head.innerHTML = shell('index-old.js');
});
afterEach(async () => {
  serveBuild('index-old.js');
  await noticeUpdate();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('noticeUpdate', () => {
  it('offers a build this page is not running', async () => {
    serveBuild('index-new.js');
    await noticeUpdate();
    expect(updateReady()).toBe(true);
  });

  it('offers nothing when the page already came from the newest build', async () => {
    serveBuild('index-old.js');
    await noticeUpdate();
    expect(updateReady()).toBe(false);
  });

  it.each([
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['while the server restarts', async () => new Response('Bad gateway', { status: 502 })],
  ])('offers nothing %s', async (_when, answer) => {
    serve(answer);
    await noticeUpdate();
    expect(updateReady()).toBe(false);
  });
});

it('keeps offering an update when a later check fails', async () => {
  serveBuild('index-new.js');
  await noticeUpdate();
  serve(() => Promise.reject(new TypeError('Failed to fetch')));
  await noticeUpdate();
  expect(updateReady()).toBe(true);
});

describe('moving to a new build', () => {
  // What a move leaves owed lasts as long as the page, so each test gets a page of its own.
  async function freshPage() {
    vi.resetModules();
    const app = await import('../appUpdate');
    const { holdUnsaved: hold } = await import('../unsaved');
    return { ...app, hold };
  }

  it('reloads a hidden page left on the last build', async () => {
    const { moveToNewBuild } = await freshPage();
    serveBuild('index-new.js');
    setVisibility('hidden');
    const reload = vi.fn();
    await moveToNewBuild(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves a page already on the new build alone', async () => {
    const { moveToNewBuild, payOwedReload } = await freshPage();
    serveBuild('index-old.js');
    setVisibility('hidden');
    const reload = vi.fn();
    await moveToNewBuild(reload);
    payOwedReload(reload);
    expect(reload).not.toHaveBeenCalled();
  });

  it('never reloads in front of someone: it offers the update, and waits until they leave', async () => {
    const page = await freshPage();
    serveBuild('index-new.js');
    const reload = vi.fn();
    await page.moveToNewBuild(reload);
    expect(reload).not.toHaveBeenCalled();
    expect(page.updateReady()).toBe(true);
    setVisibility('hidden');
    page.payOwedReload(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  // iOS pauses a page as it is left, just as the new worker takes over.
  it('asks without a time limit, so a paused page gets its answer when it wakes', async () => {
    const page = await freshPage();
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    let wake = (_answer: Response) => {};
    serve(() => new Promise((resolve) => (wake = resolve)));
    setVisibility('hidden');
    const reload = vi.fn();
    const moving = page.moveToNewBuild(reload);
    wake(new Response(shell('index-new.js')));
    await moving;
    expect(timeout).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['holds off when someone is back', 'visible', 0],
    ['reloads when it is still hidden', 'hidden', 1],
  ] as const)('a page that slept through the check %s', async (_what, state, reloads) => {
    const page = await freshPage();
    vi.useFakeTimers();
    let wake = (_answer: Response) => {};
    serve(() => new Promise((resolve) => (wake = resolve)));
    setVisibility('hidden');
    const reload = vi.fn();
    const moving = page.moveToNewBuild(reload);
    vi.setSystemTime(Date.now() + 60_000);
    wake(new Response(shell('index-new.js')));
    await vi.waitFor(() => expect(page.updateReady()).toBe(true));
    expect(reload).not.toHaveBeenCalled();
    setVisibility(state);
    await vi.advanceTimersByTimeAsync(500);
    await moving;
    expect(reload).toHaveBeenCalledTimes(reloads);
  });

  it.each([
    ['failed', () => Promise.reject(new TypeError('Load failed'))],
    ['was never answered', () => new Promise<Response>(() => {})],
  ])('asks again on coming back when the first try %s', async (_what, answer) => {
    const page = await freshPage();
    serve(answer);
    setVisibility('hidden');
    const reload = vi.fn();
    void page.moveToNewBuild(reload);
    await new Promise((done) => setTimeout(done));
    expect(reload).not.toHaveBeenCalled();

    serveBuild('index-new.js');
    setVisibility('visible');
    page.payOwedReload(reload);
    await vi.waitFor(() => expect(page.updateReady()).toBe(true));
    expect(reload).not.toHaveBeenCalled();
    setVisibility('hidden');
    page.payOwedReload(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits for unsaved work, then reloads the next time the page is hidden', async () => {
    const page = await freshPage();
    const release = page.hold();
    serveBuild('index-new.js');
    setVisibility('hidden');
    const reload = vi.fn();
    await page.moveToNewBuild(reload);
    page.payOwedReload(reload);
    expect(reload).not.toHaveBeenCalled();
    release();
    page.payOwedReload(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('openInNewBuild', () => {
  it.each([
    ['moves on when a release replaced this build', 'index-new.js', true],
    ['leaves an ordinary failed download alone', 'index-old.js', false],
  ])('%s', async (_what, entry, moves) => {
    serveBuild(entry);
    const reload = vi.fn();
    expect(await openInNewBuild(trackOpening(), reload)).toBe(moves);
    expect(reload).toHaveBeenCalledTimes(moves ? 1 : 0);
  });

  it('never cuts off a save still on its way', async () => {
    serveBuild('index-new.js');
    const release = holdUnsaved();
    const reload = vi.fn();
    expect(await openInNewBuild(trackOpening(), reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    release();
  });

  it('gives up on a server that never answers, so the failure can be shown', async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    vi.stubGlobal(
      'fetch',
      (_url: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(signal.reason as Error)),
        ),
    );
    const reload = vi.fn();
    const opening = openInNewBuild(trackOpening(), reload);
    limit.abort();
    expect(await opening).toBe(false);
    expect(timeout).toHaveBeenCalledWith(3000);
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    ['went to another page', () => window.history.pushState(null, '', '/elsewhere')],
    [
      'opened a dialog',
      () => document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>'),
    ],
  ])('leaves someone alone who %s during the check', async (_what, moveOn) => {
    const start = window.location.href;
    serveBuild('index-new.js');
    const reload = vi.fn();
    const opening = openInNewBuild(trackOpening(), reload);
    moveOn();
    expect(await opening).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    window.history.replaceState(null, '', start);
  });

  it('moves on from a menu that was already open', async () => {
    document.body.innerHTML = '<div role="dialog"></div>';
    serveBuild('index-new.js');
    const reload = vi.fn();
    expect(await openInNewBuild(trackOpening(), reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('updateNow', () => {
  it('reloads without asking when nothing would be lost, the phone’s menu being open or not', () => {
    const confirm = vi.spyOn(window, 'confirm');
    document.body.innerHTML = '<div role="dialog"></div>';
    const reload = vi.fn();
    updateNow(reload);
    expect(confirm).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['stays when they decline', false, 0],
    ['reloads when they agree', true, 1],
  ])('asks first over unsaved work, and %s', (_what, answer, reloads) => {
    const release = holdUnsaved();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    const reload = vi.fn();
    updateNow(reload);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(reloads);
    // A leave guard would ask again.
    expect(isDiscarding()).toBe(answer);
    release();
  });
});
