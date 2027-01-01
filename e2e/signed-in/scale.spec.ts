import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('a connected scale fills in the yield, and its curve is kept with the shot', async ({
  page,
}) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Weighed e2e');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  // No real Bluetooth in a test, so a scale that weighs what it is told to stands in.
  await page.addInitScript(() => {
    const weight = Object.assign(new EventTarget(), {
      value: undefined as DataView | undefined,
      startNotifications: async () => weight,
    });
    const command = {
      properties: { write: true },
      writeValueWithResponse: async (bytes: Uint8Array) => {
        Object.assign(window, { sent: [...bytes] });
      },
    };
    const gatt = {
      connected: false,
      connect: async () => {
        gatt.connected = true;
        return {
          getPrimaryService: async () => ({
            getCharacteristic: async (id: number) => (id === 0xff12 ? command : weight),
          }),
        };
      },
      disconnect: () => {
        gatt.connected = false;
      },
    };
    const device = Object.assign(new EventTarget(), { gatt, name: 'BOOKOO_SC_U' });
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
  await expect(page.getByRole('button', { name: 'BOOKOO_SC_U, connected' })).toBeVisible();
  const panel = page.getByRole('group', { name: 'Your scale' });
  await expect(panel).toContainText('Ready when you are.');
  await panel.getByRole('button', { name: 'Tare' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { sent?: number[] }).sent))
    .toEqual([0x03, 0x0a, 0x01, 0x00, 0x00, 0x08]);
  const figures = page.getByLabel('Yield (g)');
  const top = async () => (await figures.boundingBox())?.y;
  const before = await top();

  // 36 g over 20 s, then still. Each part is sent at once, on a clock that runs ahead only while it is sent.
  await page.evaluate(() => {
    let now = performance.now();
    Object.assign(window, {
      pour: (from: number, to: number) => {
        const { weigh } = window as unknown as { weigh: (tenths: number) => void };
        const clock = performance.now;
        performance.now = () => now;
        for (let i = from; i < to; i++) {
          now += 100;
          weigh(Math.round(Math.min(200, Math.max(0, i)) * 1.8));
        }
        performance.now = clock;
      },
    });
  });
  const pour = (from: number, to: number) =>
    page.evaluate(
      ([a, b]) => (window as unknown as { pour: (a: number, b: number) => void }).pour(a, b),
      [from, to],
    );
  await pour(-20, 101);
  // Half way, it is drawn as it lands.
  await expect(panel).toContainText('Pouring');
  await expect(panel.getByRole('img', { name: /^Weight: 18 g,/ })).toBeVisible();
  await pour(101, 231);
  await expect(panel).toContainText('Got it. Now add your shot time.');
  // A pour MUST NOT move the fields under it.
  expect(await top()).toBe(before);

  await expect(page.getByLabel('Yield (g)')).toHaveValue('36');
  await expect(page.getByText(/From your scale · ratio/)).toBeVisible();
  await expect(page.getByLabel('Shot time (s)')).toHaveValue('');
  await page.getByLabel('Shot time (s)').fill('27');
  const profile = page.getByLabel('Profile');
  if (!(await profile.isVisible())) await page.getByText('Recipe', { exact: true }).click();
  await profile.selectOption('Weighed e2e');
  // The profile's own target MUST NOT replace what was weighed.
  await expect(page.getByLabel('Yield (g)')).toHaveValue('36');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();

  // The saved shot shows what the scale saw, under the profile's pressure.
  await page.goto('/shots');
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first()
    .click();
  const scale = page.getByRole('region', { name: 'Extraction' });
  await expect(
    scale.getByRole('img', { name: /^Weight: 36 g, Flow: peak 1\.[89] g\/s$/ }),
  ).toBeVisible();
  await expect(scale).toContainText('about when the pour began, 7 s in');
  const plan = scale.getByRole('img', { name: /^Planned pressure/ });
  await expect(plan).toBeHidden();
  await scale.getByText('Planned pressure').first().click();
  await expect(plan).toBeVisible();
});
