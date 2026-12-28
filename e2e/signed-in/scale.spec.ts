import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('a connected scale fills in the yield, and the time is still typed', async ({ page }) => {
  // No real Bluetooth in a test, so a scale that weighs what it is told to stands in.
  await page.addInitScript(() => {
    const weight = Object.assign(new EventTarget(), {
      value: undefined as DataView | undefined,
      startNotifications: async () => weight,
    });
    const gatt = {
      connected: false,
      connect: async () => {
        gatt.connected = true;
        return { getPrimaryService: async () => ({ getCharacteristic: async () => weight }) };
      },
      disconnect: () => {
        gatt.connected = false;
      },
    };
    const device = Object.assign(new EventTarget(), { gatt });
    Object.defineProperty(navigator, 'bluetooth', {
      value: { requestDevice: async () => device },
    });
    Object.assign(window, {
      weigh: (tenths: number) => {
        const bytes = new Uint8Array(20);
        bytes.set([0x03, 0x0b, 0, 0, 0, 1, 0x2b, 0, (tenths * 10) >> 8, (tenths * 10) & 0xff]);
        bytes[19] = bytes.reduce((a, b) => a ^ b, 0);
        weight.value = new DataView(bytes.buffer);
        weight.dispatchEvent(new Event('characteristicvaluechanged'));
      },
    });
  });
  await page.goto('/log');
  await page.getByRole('button', { name: 'Connect scale' }).click();
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible();

  // 36 g over 20 s, then still. Sent at once, on a clock that runs ahead only while it is sent.
  await page.evaluate(() => {
    const { weigh } = window as unknown as { weigh: (tenths: number) => void };
    const clock = performance.now;
    let now = performance.now();
    performance.now = () => now;
    for (let i = -20; i <= 230; i++) {
      now += 100;
      weigh(Math.round(Math.min(200, Math.max(0, i)) * 1.8));
    }
    performance.now = clock;
  });

  await expect(page.getByLabel('Yield (g)')).toHaveValue('36');
  await expect(page.getByText(/From your scale · ratio/)).toBeVisible();
  await expect(page.getByLabel('Time (s)')).toHaveValue('');
  await page.getByLabel('Time (s)').fill('27');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();
});
