import { vi } from 'vitest';
import { scaleMessage } from './scaleMessage';

// A scale and the browser's Bluetooth around it. Give it back with `remove`.
export function fakeScale() {
  const weight = Object.assign(new EventTarget(), {
    value: undefined as DataView | undefined,
    startNotifications: vi.fn(async () => weight),
  });
  const service = { getCharacteristic: vi.fn(async () => weight) };
  const device = Object.assign(new EventTarget(), {
    name: 'BOOKOO_SC_U',
    gatt: {
      connected: false,
      connect: vi.fn(async () => {
        device.gatt.connected = true;
        return { getPrimaryService: async () => service };
      }),
      disconnect: vi.fn(() => {
        if (!device.gatt.connected) return;
        device.gatt.connected = false;
        device.dispatchEvent(new Event('gattserverdisconnected'));
      }),
    },
  });
  const requestDevice = vi.fn(async (_options: RequestDeviceOptions) => device);
  const getAvailability = vi.fn(async () => true);
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: { requestDevice, getAvailability },
  });

  return {
    requestDevice,
    getAvailability,
    gatt: device.gatt,
    send(grams: number) {
      weight.value = scaleMessage(grams);
      weight.dispatchEvent(new Event('characteristicvaluechanged'));
    },
    // Out of range, asleep or switched off.
    drop: () => device.gatt.disconnect(),
    remove: () => Reflect.deleteProperty(navigator, 'bluetooth'),
  };
}
