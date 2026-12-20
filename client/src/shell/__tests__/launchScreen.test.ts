import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseLaunchScreen } from '../launchScreen';

let launch: HTMLElement;
let root: HTMLElement;

// As index.html and vite.config.ts lay them out.
beforeEach(() => {
  launch = document.createElement('div');
  launch.id = 'launch';
  root = document.createElement('div');
  root.id = 'root';
  document.body.append(launch, root);
  document.documentElement.dataset.standalone = '';
  vi.stubGlobal('CSS', { supports: () => true });
});

afterEach(() => {
  launch.remove();
  root.remove();
  delete document.documentElement.dataset.standalone;
  vi.unstubAllGlobals();
});

const showBoot = () => {
  const boot = document.createElement('div');
  boot.className = 'boot';
  root.append(boot);
  return boot;
};

describe('releaseLaunchScreen', () => {
  it('stays through boot and goes once its wipe ends', () => {
    const boot = showBoot();
    releaseLaunchScreen(launch);
    expect(launch.isConnected).toBe(true);

    boot.remove();
    launch.dispatchEvent(new Event('transitionend'));
    expect(launch.isConnected).toBe(false);
  });

  it('stays while a bare fallback is still on screen', () => {
    showBoot();
    releaseLaunchScreen(launch);
    launch.dispatchEvent(new Event('transitionend'));
    expect(launch.isConnected).toBe(true);
  });

  it('ignores a transition inside it', () => {
    const mark = document.createElement('svg');
    launch.append(mark);
    releaseLaunchScreen(launch);
    mark.dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(launch.isConnected).toBe(true);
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
