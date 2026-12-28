import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScale } from '../../test/fakeScale';
import recorded from './fixtures/recordedShots.json';

let scale: ReturnType<typeof fakeScale>;
let lib: typeof import('../scale');

beforeEach(async () => {
  scale = fakeScale();
  // A fresh module each time, as on a page load.
  vi.resetModules();
  lib = await import('../scale');
});
afterEach(() => {
  scale.remove();
  vi.useRealTimers();
});

const pickerClosed = () =>
  scale.requestDevice.mockRejectedValueOnce(new DOMException('cancelled', 'NotFoundError'));

describe('scale connection', () => {
  it('shows the weight, and the shot once it is over', async () => {
    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'on', weightG: null, shot: null });

    const clock = vi.spyOn(performance, 'now');
    const { t, g } = recorded[0];
    t.forEach((at, i) => {
      clock.mockReturnValue(at);
      scale.send(g[i]);
      if (at > 12_000 && at < 24_000) expect(lib.scaleState().pouring).toBe(true);
    });
    clock.mockRestore();
    expect(lib.scaleState()).toMatchObject({ weightG: 0.1, pouring: false, shot: { yieldG: 36 } });

    lib.clearScaleShot();
    expect(lib.scaleState()).toMatchObject({ status: 'on', shot: null });
  });

  it('says so when nothing was picked, and offers the list again', async () => {
    pickerClosed();
    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: 'not-picked' });

    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'on', problem: null });
  });

  it('opens the list again after a scale could not be reached', async () => {
    scale.gatt.connect.mockRejectedValueOnce(new DOMException('gone', 'NetworkError'));
    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: 'unreachable' });

    await lib.connectScale();
    expect(scale.requestDevice).toHaveBeenCalledTimes(2);
    expect(lib.scaleState().status).toBe('on');
  });

  it('gives up on a scale that never answers', async () => {
    vi.useFakeTimers();
    scale.gatt.connect.mockReturnValueOnce(new Promise(() => {}));
    const connecting = lib.connectScale();
    await vi.advanceTimersByTimeAsync(20_000);
    await connecting;
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: 'unreachable' });
  });

  it('says when the scale drops out, and reconnects without the list', async () => {
    await lib.connectScale();
    scale.send(12);
    scale.drop();
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: 'lost', weightG: null });

    await lib.connectScale();
    expect(scale.requestDevice).toHaveBeenCalledOnce();
    expect(lib.scaleState()).toMatchObject({ status: 'on', problem: null });
  });

  it('lets go quietly when asked to, even while still connecting', async () => {
    await lib.connectScale();
    lib.disconnectScale();
    expect(scale.gatt.connected).toBe(false);
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: null });

    const connecting = lib.connectScale();
    lib.disconnectScale();
    await connecting;
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: null });
  });
});
