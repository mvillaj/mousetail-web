import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('add a coffee, land on its page, and find it on the shelf', async ({ page }) => {
  // Unique per run: the Clerk user persists between runs even though the
  // database does not, and a fixed name would hide a stale-data bug.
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

  // Back on the shelf after a full load, so it reached the API and not just
  // local state.
  await page.goto('/coffees');
  await expect(page.getByRole('link', { name })).toBeVisible();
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
  const detailPhoto = page.locator('.coffee-detail-photo img');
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
