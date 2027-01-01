import { vi } from 'vitest';
import { COMMAND_CHARACTERISTIC } from '../lib/bookoo';
import { scaleMessage } from './scaleMessage';

// A scale and the browser's Bluetooth around it. Give it back with `remove`.
export function fakeScale() {
  const weight = Object.assign(new EventTarget(), {
    value: undefined as DataView | undefined,
    startNotifications: vi.fn(async () => weight),
  });
  const command = {
    properties: { write: true },
    writeValueWithResponse: vi.fn(async (_bytes: Uint8Array) => {}),
    writeValueWithoutResponse: vi.fn(async (_bytes: Uint8Array) => {}),
  };
  const getCharacteristic = vi.fn(async (id: number) =>
    id === COMMAND_CHARACTERISTIC ? command : weight,
  );
  const service = { getCharacteristic };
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
    command,
    // A scale that only sends, and takes no commands.
    withoutCommands: () =>
      getCharacteristic.mockImplementation(async (id) => {
        if (id === COMMAND_CHARACTERISTIC) throw new DOMException('none', 'NotFoundError');
        return weight;
      }),
    send(grams: number) {
      weight.value = scaleMessage(grams);
      weight.dispatchEvent(new Event('characteristicvaluechanged'));
    },
    // Out of range, asleep or switched off.
    drop: () => device.gatt.disconnect(),
    remove: () => Reflect.deleteProperty(navigator, 'bluetooth'),
  };
}
