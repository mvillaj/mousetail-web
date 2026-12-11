import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('a pour is added to a logged shot and found again from the shot log', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Time (s)').fill('29');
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
  await page.getByRole('row').nth(1).click();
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
  await expect(sheet).toHaveCount(0);

  // After a full load, so it reached the API and not just local state.
  await page.reload();
  const cup = page.getByRole('img', { name: 'The cup: flat white · tulip' });
  await expect(cup).toHaveAttribute('src', /^\/api\/photos\/[0-9a-f-]{36}$/);
  await expect.poll(() => cup.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200);

  await page.goto('/shots');
  await page.getByRole('row').nth(1).getByRole('button', { name: 'See the pour' }).click();
  const view = page.getByRole('dialog', { name: 'Flat white · tulip' });
  await expect(view.getByRole('img')).toHaveAttribute('src', /^\/api\/photos\//);
  await expect(page).toHaveURL(/\/shots$/);
});

test('a pour can be added straight from the Shot logged page', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Time (s)').fill('28');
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
  await page.getByRole('row').nth(1).click();
  await expect(page.getByRole('region', { name: 'The shot' })).toContainText('Cortado · heart');
});
