import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('add a coffee, land on its page, and find it on the shelf', async ({ page }) => {
  // Unique per run: the Clerk user outlives the database, and a fixed name would hide stale data.
  const name = `E2E Guji ${Date.now()}`;

  await page.goto('/coffees');
  await page.getByRole('button', { name: 'Add coffee' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(name);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.getByRole('button', { name: 'Add coffee' }).click();

  // Saving opens the new coffee's own page.
  await expect(page).toHaveURL(/\/coffees\/[^/]+$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  // After a full load, so it reached the API and not just local state.
  await page.goto('/coffees');
  await expect(page.getByRole('link', { name })).toBeVisible();
});

test('finish a bag, start the next one, then put the coffee away', async ({ page }) => {
  const name = `E2E Bags ${Date.now()}`;
  // Local dates: the date inputs take local, not UTC.
  const daysAgo = (n: number) => {
    const d = new Date(Date.now() - n * 86400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  await page.goto('/coffees');
  await page.getByRole('button', { name: 'Add coffee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(name);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.getByLabel('Roast date').fill(daysAgo(20));
  await dialog.getByRole('button', { name: 'Add coffee' }).click();

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByRole('img', { name: '20 days off roast, in its window' })).toBeVisible();

  await page.getByRole('button', { name: 'More for this coffee' }).click();
  await page.getByRole('menuitem', { name: 'Edit coffee' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit coffee' });
  await edit.getByLabel('Roaster').fill('E2E Roasters & Co');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByText('E2E Roasters & Co')).toBeVisible();

  await page.getByRole('button', { name: 'Finished the bag' }).click();
  const finishing = page.getByRole('dialog', { name: 'Finished the bag?' });
  await finishing.getByLabel('Roast date on the new bag').fill(daysAgo(2));
  await finishing.getByRole('button', { name: 'Start the new bag' }).click();
  await expect(page.getByRole('img', { name: '2 days off roast, still resting' })).toBeVisible();
  await expect(page.getByText('One earlier bag')).toBeVisible();

  await page.getByRole('button', { name: 'Finished the bag' }).click();
  await page
    .getByRole('dialog', { name: 'Finished the bag?' })
    .getByRole('button', { name: 'No new bag yet' })
    .click();
  await expect(page.getByRole('img', { name: /^Bag finished/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Log a shot/ })).toHaveCount(0);

  // A full load, so the grouping comes from the server.
  await page.goto('/coffees');
  const finished = page.getByRole('region', { name: 'Finished' });
  await expect(finished.getByRole('link', { name })).toBeVisible();
});

test('freeze a bag, find it in the freezer, then take it out', async ({ page }) => {
  const name = `E2E Freezer ${Date.now()}`;
  // Local dates: the date inputs take local, not UTC.
  const daysAgo = (n: number) => {
    const d = new Date(Date.now() - n * 86400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  await page.goto('/coffees');
  await page.getByRole('button', { name: 'Add coffee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(name);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.getByLabel('Roast date').fill(daysAgo(20));
  await dialog.getByRole('button', { name: 'Add coffee' }).click();
  await expect(page.getByRole('img', { name: '20 days off roast, in its window' })).toBeVisible();

  await page.getByRole('button', { name: 'More for this coffee' }).click();
  await page.getByRole('menuitem', { name: 'Freeze bag' }).click();
  const freezing = page.getByRole('dialog', { name: 'Freeze this bag' });
  await freezing.getByLabel('Frozen on').fill(daysAgo(10));
  await freezing.getByRole('button', { name: 'Freeze bag' }).click();
  await expect(
    page.getByRole('img', { name: /^10 days off roast, in its window, paused in the freezer/ }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Log a shot/ })).toHaveCount(0);

  // A full load, so the grouping comes from the server.
  await page.goto('/coffees');
  const freezer = page.getByRole('region', { name: 'In the freezer' });
  await freezer.getByRole('link', { name }).click();

  await page.getByRole('button', { name: 'Take out' }).click();
  await page
    .getByRole('dialog', { name: 'Take it out of the freezer' })
    .getByRole('button', { name: 'Take out' })
    .click();
  await expect(page.getByRole('img', { name: '10 days off roast, in its window' })).toBeVisible();
  await expect(page.getByText('20 days since roast, 10 of them in the freezer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finished the bag' })).toBeVisible();
});

test('add a bag photo, see it on the card, then take it down', async ({ page }) => {
  const name = `E2E Photo ${Date.now()}`;
  await page.goto('/coffees');

  // A phone-sized JPEG, drawn in the page: big enough that it has to be shrunk.
  const jpeg = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 3024;
    canvas.height = 4032;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#2a6f97';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#f4d35e';
    ctx.fillRect(600, 1200, 1800, 1600);
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });

  await page.getByRole('button', { name: 'Add coffee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(name);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'bag.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(jpeg),
  });
  await expect(dialog.getByRole('button', { name: 'Replace photo' })).toBeVisible();

  const upload = page.waitForRequest(
    (r) => r.method() === 'PUT' && /\/api\/coffees\/[^/]+\/photo$/.test(r.url()),
  );
  await dialog.getByRole('button', { name: 'Add coffee' }).click();
  // Shrunk and re-encoded before it left the browser.
  const sent = (await upload).postDataBuffer()!;
  expect(sent.length).toBeLessThan(400_000);

  // On the coffee's own page...
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const detailPhoto = page.locator('.bag-photo img');
  await expect(detailPhoto).toHaveAttribute('src', /^\/api\/photos\/[0-9a-f-]{36}$/);
  await expect
    .poll(() => detailPhoto.evaluate((img: HTMLImageElement) => img.naturalHeight))
    .toBe(1200);

  // ...and on the card, loaded by a plain <img> with no session token.
  await page.goto('/coffees');
  const card = page.locator('article.coffee-card', { has: page.getByRole('link', { name }) });
  const cardPhoto = card.locator('img.coffee-photo');
  await expect(cardPhoto).toBeVisible();
  await expect
    .poll(() => cardPhoto.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(900);

  // Take it down from the card's menu; the roast tile stands in.
  await card.getByRole('button', { name: `More for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit coffee' });
  await edit.getByRole('button', { name: 'Remove' }).click();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  await expect(card.locator('.coffee-photo-empty')).toBeVisible();
  await expect(card.locator('img')).toHaveCount(0);
});

test('keep a spare bag in the freezer, then open it as the next bag', async ({ page }) => {
  const name = `E2E Spares ${Date.now()}`;
  // Local dates: the date inputs take local, not UTC.
  const daysAgo = (n: number) => {
    const d = new Date(Date.now() - n * 86400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  await page.goto('/coffees');
  await page.getByRole('button', { name: 'Add coffee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(name);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.getByLabel('Roast date').fill(daysAgo(20));
  await dialog.getByRole('button', { name: 'Add coffee' }).click();
  await expect(page.getByRole('img', { name: '20 days off roast, in its window' })).toBeVisible();

  await page.getByRole('button', { name: 'More for this coffee' }).click();
  await page.getByRole('menuitem', { name: 'Add a bag' }).click();
  const adding = page.getByRole('dialog', { name: 'Add a bag' });
  await adding.getByLabel('Roast date').fill(daysAgo(15));
  await adding.getByRole('button', { name: 'Add bag' }).click();
  const spares = page.getByRole('region', { name: 'Spare bags' });
  await expect(spares.getByText('Sealed on the shelf')).toBeVisible();

  // Frozen from its own row, through the spare's freezer route.
  await spares.getByRole('button', { name: /^Freeze the bag roasted/ }).click();
  const freezing = page.getByRole('dialog', { name: 'Freeze this bag' });
  await freezing.getByLabel('Frozen on').fill(daysAgo(12));
  await freezing.getByRole('button', { name: 'Freeze bag' }).click();
  await expect(spares.getByText('Paused at day 3')).toBeVisible();
  // The open bag is untouched by the spare's freezer time.
  await expect(page.getByRole('img', { name: '20 days off roast, in its window' })).toBeVisible();

  // A full load, so the grouping comes from the server.
  await page.goto('/coffees');
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name }) });
  // Not "On the shelf" by name: a shelf with nothing else to group has no headings.
  await expect(
    card.getByRole('img', { name: '2 bags: the open one and 1 spare, in the freezer' }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'In the freezer' }).getByRole('link', { name }),
  ).toHaveCount(0);
  await card.getByRole('link', { name }).click();

  await page.getByRole('button', { name: 'Finished the bag' }).click();
  const finishing = page.getByRole('dialog', { name: 'Finished the bag?' });
  await expect(finishing.getByRole('radio', { name: /in the freezer$/ })).toBeChecked();
  await expect(finishing.getByLabel('Taken out of the freezer on')).toHaveValue(daysAgo(0));
  await finishing.getByRole('button', { name: 'Open this bag' }).click();

  // Roasted 15 days ago, 12 of them in the freezer.
  await expect(page.getByRole('img', { name: /^3 days off roast/ })).toBeVisible();
  await expect(page.getByText('15 days since roast, 12 of them in the freezer')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Spare bags' })).toHaveCount(0);
  await expect(page.getByText('One earlier bag')).toBeVisible();
});

// Placeholders that hold too little room push the page down as each answer lands.
for (const { screen, width, height } of [
  { screen: 'a phone', width: 390, height: 844 },
  { screen: 'a tablet', width: 820, height: 1180 },
  { screen: 'a desktop', width: 1440, height: 900 },
]) {
  test(`on ${screen}, a coffee lands where its placeholders were`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
    const coffee = {
      id: 'cof_1',
      ownerName: 'E2E Brewer',
      name: 'Guji Hambela',
      roaster: 'E2E Roasters',
      origin: 'Ethiopia',
      region: 'Guji',
      producer: null,
      varietal: 'Heirloom',
      process: 'washed',
      roastLevel: 'light',
      altitudeMasl: 2100,
      roastDate: new Date(Date.now() - 20 * 86400_000).toLocaleDateString('en-CA'),
      tastingNotes: ['peach', 'jasmine', 'black tea'],
      url: null,
      notes: null,
      isPublic: false,
      clonedFromId: null,
      createdAt: daysAgo(18),
      pinnedAt: null,
      finishedAt: null,
      bagOpenedAt: daysAgo(18),
      freezer: [],
      spareBags: [],
      photoUrl: null,
      pastBags: [],
      avgRating: 4,
    };
    const shots = Array.from({ length: 6 }, (_, i) => ({
      id: `shot_${i}`,
      coffeeId: 'cof_1',
      brewedAt: daysAgo(i + 1),
      grindSetting: 4 + (i % 3) * 0.5,
      grindMicrons: null,
      doseG: 18,
      yieldG: 36,
      shotTimeS: i === 0 ? 17 : 28,
      rating: 4,
      tasteBalance: i === 0 ? -1 : 0,
      flavourNotes: [],
      notes: null,
    }));
    // Each answer waits for its release, so every stage is on screen to measure.
    let releaseCoffee = (_ownerId: string) => {};
    const owner = new Promise<string>((resolve) => (releaseCoffee = resolve));
    let releaseShots = () => {};
    const shotsReleased = new Promise<void>((resolve) => (releaseShots = resolve));
    // Without a key the page adds a line saying so.
    await page.route('**/api/ai/status', (route) => route.fulfill({ json: { enabled: true } }));
    await page.route('**/api/coffees/cof_1', async (route) =>
      route.fulfill({ json: { ...coffee, ownerId: await owner } }),
    );
    await page.route('**/api/shots?coffeeId=cof_1', async (route) => {
      await shotsReleased;
      await route.fulfill({ json: shots });
    });

    const parts = ['.bag-head h1', '.bag-sheet', '.bag-dialin', '.bag-shots-card'] as const;
    const tops = () =>
      Promise.all(
        parts.map(async (part) => (await page.locator(`main ${part}`).boundingBox())?.y ?? NaN),
      );
    const expectHeld = (now: number[], before: number[]) =>
      parts.forEach((part, i) =>
        expect.soft(Math.abs(now[i] - before[i]), `${part} moved`).toBeLessThan(2),
      );

    const me = page.waitForResponse('**/api/auth/me');
    await page.goto('/coffees/cof_1');
    const { id: ownerId } = await (await me).json();
    await expect(
      page.locator('.shell:not(.shell-loading) .bag-sheet .skeleton-photo'),
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const placeholders = await tops();

    releaseCoffee(ownerId);
    await expect(page.getByRole('heading', { level: 1, name: coffee.name })).toBeVisible();
    const withCoffee = await tops();
    expectHeld(withCoffee, placeholders);

    releaseShots();
    await expect(page.locator('.bag-shots .skeleton-text')).toHaveCount(0);
    expectHeld(await tops(), placeholders);
  });
}
