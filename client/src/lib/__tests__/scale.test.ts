import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScale } from '../../test/fakeScale';
import { TARE } from '../bookoo';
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
    expect(lib.scaleState()).toMatchObject({
      status: 'on',
      name: 'BOOKOO_SC_U',
      weightG: null,
      shot: null,
    });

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

  it('forgets the shot that was logged, late drips and all, but not the one after', async () => {
    await lib.connectScale();
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    let grams = 0;
    const pour = (seconds: number, gPerS: number) => {
      for (let i = 0; i < seconds * 10; i++) {
        now += 100;
        grams += gPerS / 10;
        scale.send(Math.round(grams * 10) / 10);
      }
    };
    pour(1, 0);
    pour(20, 1.8);
    expect(lib.scaleState().trace.at(-1)).toBeCloseTo(36, 0);
    pour(3, 0);
    expect(lib.scaleState().trace).toEqual([]);
    const first = lib.scaleState().shot;
    if (!first) throw new Error('The first shot was not found');
    expect(first.yieldG).toBe(36);
    lib.scaleShotLogged(first);
    pour(1, 0.8);
    expect(lib.scaleState()).toMatchObject({ pouring: true, trace: [] });
    pour(3, 0);
    expect(lib.scaleState().shot).toBeNull();

    grams = 0;
    pour(4, 0);
    pour(20, 1.7);
    pour(3, 0);
    // The first shot saved late MUST NOT take the second with it.
    lib.scaleShotLogged(first);
    expect(lib.scaleState().shot).toMatchObject({ yieldG: 34 });
    clock.mockRestore();
  });

  it('says nothing when the list is closed, and offers it again', async () => {
    pickerClosed();
    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: null });

    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'on', problem: null });
  });

  it('says so when there is no Bluetooth to list scales with', async () => {
    pickerClosed();
    scale.getAvailability.mockResolvedValueOnce(false);
    await lib.connectScale();
    expect(lib.scaleState()).toMatchObject({ status: 'off', problem: 'no-bluetooth' });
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

  it('zeroes the scale, by the kind of write it takes', async () => {
    await lib.connectScale();
    expect(lib.scaleState().canTare).toBe(true);
    await lib.tareScale();
    expect(scale.command.writeValueWithResponse).toHaveBeenCalledExactlyOnceWith(TARE);

    scale.command.properties.write = false;
    await lib.tareScale();
    expect(scale.command.writeValueWithoutResponse).toHaveBeenCalledExactlyOnceWith(TARE);
    expect(lib.scaleState()).toMatchObject({ status: 'on', problem: null });
  });

  it('says when the scale could not be zeroed, until it is', async () => {
    await lib.connectScale();
    scale.command.writeValueWithResponse.mockRejectedValueOnce(new DOMException('busy'));
    await lib.tareScale();
    expect(lib.scaleState()).toMatchObject({ status: 'on', problem: 'tare-failed' });
    await lib.tareScale();
    expect(lib.scaleState().problem).toBeNull();
  });

  it('still weighs with a scale that takes no commands', async () => {
    scale.withoutCommands();
    await lib.connectScale();
    scale.send(12);
    expect(lib.scaleState()).toMatchObject({ status: 'on', canTare: false, weightG: 12 });
    await lib.tareScale();
    expect(lib.scaleState().problem).toBeNull();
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
