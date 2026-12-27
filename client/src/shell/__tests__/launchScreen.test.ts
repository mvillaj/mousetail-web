import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseLaunchScreen } from '../launchScreen';

let launch: HTMLElement;

// As index.html and vite.config.ts lay it out, in the installed app.
beforeEach(() => {
  launch = document.createElement('div');
  launch.id = 'launch';
  // jsdom has no Web Animations.
  launch.getAnimations = () => [];
  document.body.append(launch);
  document.documentElement.dataset.standalone = '';
  vi.stubGlobal('CSS', { supports: () => true });
});

afterEach(() => {
  launch.remove();
  delete document.documentElement.dataset.standalone;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// jsdom runs no transitions: the inline style stands in for where index.html's CSS has taken it.
function transitionEnds(propertyName: string, visibility: 'hidden' | 'visible', target = launch) {
  launch.style.visibility = visibility;
  const event = new Event('transitionend', { bubbles: true });
  Object.defineProperty(event, 'propertyName', { value: propertyName });
  target.dispatchEvent(event);
}

describe('releaseLaunchScreen', () => {
  it('goes once its exit ends', () => {
    releaseLaunchScreen(launch);
    expect(launch.isConnected).toBe(true);
    transitionEnds('visibility', 'hidden');
    expect(launch.isConnected).toBe(false);
  });

  it('stays when it has come back over a page still loading', () => {
    releaseLaunchScreen(launch);
    transitionEnds('visibility', 'visible');
    expect(launch.isConnected).toBe(true);
  });

  it('goes when the fade itself reports its end', () => {
    releaseLaunchScreen(launch);
    transitionEnds('opacity', 'hidden');
    expect(launch.isConnected).toBe(false);
  });

  // Left in place, it would come back over the placeholders of every slow page.
  it('goes once hidden even if no end is reported', () => {
    vi.useFakeTimers();
    releaseLaunchScreen(launch);
    vi.advanceTimersByTime(1000);
    expect(launch.isConnected).toBe(true);
    launch.style.visibility = 'hidden';
    vi.advanceTimersByTime(250);
    expect(launch.isConnected).toBe(false);
  });

  it('ignores a transition inside it', () => {
    const mark = document.createElement('span');
    launch.append(mark);
    releaseLaunchScreen(launch);
    transitionEnds('visibility', 'hidden', mark);
    expect(launch.isConnected).toBe(true);
  });

  it('is held for a minimum time, so a quick load still shows it', async () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(0);
    releaseLaunchScreen(launch);
    await vi.advanceTimersByTimeAsync(1499);
    expect(launch.dataset.held).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(launch.dataset.held).toBe('');
  });

  it('is held past the minimum until an entrance that started late has ended', async () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(0);
    let end = () => {};
    const finished = new Promise<void>((resolve) => {
      end = resolve;
    });
    launch.getAnimations = () => [{ finished } as unknown as Animation];
    releaseLaunchScreen(launch);
    await vi.advanceTimersByTimeAsync(2000);
    expect(launch.dataset.held).toBeUndefined();
    end();
    await vi.advanceTimersByTimeAsync(0);
    expect(launch.dataset.held).toBe('');
  });

  it('counts the time already spent loading toward the hold', async () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(800);
    releaseLaunchScreen(launch);
    await vi.advanceTimersByTimeAsync(700);
    expect(launch.dataset.held).toBe('');
  });

  it('gives up waiting for a slow first page', () => {
    vi.useFakeTimers();
    releaseLaunchScreen(launch);
    vi.advanceTimersByTime(3999);
    expect(launch.dataset.done).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(launch.dataset.done).toBe('');
  });

  it('goes at once in a browser tab', () => {
    delete document.documentElement.dataset.standalone;
    releaseLaunchScreen(launch);
    expect(launch.isConnected).toBe(false);
  });

  // Its CSS could never hide it there, so it would cover the app.
  it('goes at once where the browser has no :has()', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    releaseLaunchScreen(launch);
    expect(launch.isConnected).toBe(false);
  });
});
