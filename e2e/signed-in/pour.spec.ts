import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('a pour is added to a logged shot and found again from the shot log', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('29');
  await page.getByLabel('Yield (g)').fill('37');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();

  // A real image, drawn in the page, so the browser's own shrink-and-re-encode runs on it.
  const png = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1600;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#6a4635';
    ctx.fillRect(0, 0, 1600, 1600);
    ctx.fillStyle = '#fff8ef';
    ctx.beginPath();
    ctx.arc(800, 800, 300, 0, Math.PI * 2);
    ctx.fill();
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });

  await page.goto('/shots');
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first()
    .click();
  await expect(page).toHaveURL(/\/shots\/[^/]+$/);
  await page.getByRole('button', { name: 'Add your pour' }).click();

  const sheet = page.getByRole('dialog', { name: 'Add your pour' });
  await sheet.getByRole('button', { name: 'Flat white' }).click();
  await sheet.getByRole('button', { name: 'Tulip' }).click();
  await sheet.locator('input[type="file"]').setInputFiles({
    name: 'cup.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png),
  });
  await expect(sheet.getByRole('button', { name: 'Replace photo' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Save pour' }).click();
  // Any dialog: once the drink saves, the title turns to "Edit the pour" while the photo uploads.
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // After a full load, so it reached the API and not just local state.
  await page.reload();
  const cup = page.getByRole('img', { name: 'The cup: flat white · tulip' });
  await expect(cup).toHaveAttribute('src', /^\/api\/photos\/[0-9a-f-]{36}$/);
  await expect.poll(() => cup.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200);

  await page.goto('/shots');
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first()
    .getByRole('button', { name: 'See the pour' })
    .click();
  const view = page.getByRole('dialog', { name: 'Flat white · tulip' });
  await expect(view.getByRole('img')).toHaveAttribute('src', /^\/api\/photos\//);
  await expect(page).toHaveURL(/\/shots$/);
});

test('a pour can be added straight from the Shot logged page', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('28');
  await page.getByLabel('Yield (g)').fill('36');
  await page.getByRole('button', { name: 'Log shot' }).click();
  const coach = page.getByRole('region', { name: 'What to change next' });
  await coach.getByRole('button', { name: 'Add your pour' }).click();

  const sheet = page.getByRole('dialog', { name: 'Add your pour' });
  await sheet.getByRole('button', { name: 'Cortado' }).click();
  await sheet.getByRole('button', { name: 'Heart' }).click();
  await sheet.getByRole('button', { name: 'Save pour' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(coach).toContainText('Cortado · heart');

  await page.goto('/shots');
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first()
    .click();
  await expect(page.getByRole('region', { name: 'The shot' })).toContainText('Cortado · heart');
});

test('the cup photo is moved into place before it is saved, and saved as that square', async ({
  page,
}) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('28');
  await page.getByLabel('Yield (g)').fill('36');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();

  // A wide photo with the cup off to the right, as a quick snap often is.
  const png = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2000;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas in this browser');
    ctx.fillStyle = '#6a4635';
    ctx.fillRect(0, 0, 2000, 1200);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(1500, 600, 250, 0, Math.PI * 2);
    ctx.fill();
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png'),
    );
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });

  await page.getByRole('button', { name: 'Add your pour' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add your pour' });
  await sheet.locator('input[type="file"]').setInputFiles({
    name: 'cup.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png),
  });
  const frame = sheet.getByRole('group', { name: /^Position the photo/ });
  await expect(frame.locator('img')).toHaveJSProperty('complete', true);

  // Drag the cup from the right to the middle of the circle.
  const box = await frame.boundingBox();
  if (!box) throw new Error('The crop window has no layout box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx + 60, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy, { steps: 8 });
  await page.mouse.up();
  await sheet.getByRole('button', { name: 'Save pour' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // What was stored is a square, and the cup is in its middle.
  const coach = page.getByRole('region', { name: 'What to change next' });
  await expect(coach.getByRole('button', { name: 'Edit the pour' })).toBeVisible();
  const stored = await page.evaluate(async () => {
    const token = await (
      window as unknown as { Clerk: { session: { getToken: () => Promise<string> } } }
    ).Clerk.session.getToken();
    const shots = await fetch('/api/shots?limit=1', {
      headers: { Authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    const bitmap = await createImageBitmap(await fetch(shots[0].photoUrl).then((r) => r.blob()));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas in this browser');
    ctx.drawImage(bitmap, 0, 0);
    const [r, g, b] = ctx.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data;
    return { width: bitmap.width, height: bitmap.height, centre: r + g + b };
  });
  expect(stored.width).toBe(stored.height);
  expect(stored.centre).toBeGreaterThan(700);
});
