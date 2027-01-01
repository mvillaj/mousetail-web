import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { buildDir } from './builds';
import { test } from './site';

const LIGHT = 'rgb(242, 235, 227)';
const DARK = 'rgb(40, 27, 22)';

function stylesheet(): string {
  const html = readFileSync(join(buildDir('one'), 'index.html'), 'utf8');
  const href = /<link rel="stylesheet"[^>]* href="([^"]+)"/.exec(html)?.[1];
  if (!href || !existsSync(join(buildDir('one'), href))) throw new Error('No stylesheet');
  return href;
}

// Counts only a paint of the page's own, not of the browser's blank.
const painted = (page: Page) =>
  page.waitForFunction(() => performance.getEntriesByName('first-paint').length > 0);

// As pixels: the computed values are in oklab.
const grounds = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('No canvas');
    return [document.documentElement, document.body].map((el) => {
      canvas.fillStyle = getComputedStyle(el).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
      return `rgb(${[...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).join(', ')})`;
    });
  });

for (const { name, theme, os, ground } of [
  { name: 'a first visit, whatever the system prefers', theme: null, os: 'dark', ground: LIGHT },
  { name: 'a saved light', theme: 'light', os: 'dark', ground: LIGHT },
  { name: 'a saved dark', theme: 'dark', os: 'light', ground: DARK },
  { name: 'a dark system, when following it', theme: 'auto', os: 'dark', ground: DARK },
  { name: 'a light system, when following it', theme: 'auto', os: 'light', ground: LIGHT },
] as const) {
  test(`the first paint is Mousetail's ground before the stylesheet: ${name}`, async ({
    page,
    site,
  }) => {
    await page.emulateMedia({ colorScheme: os });
    await page.addInitScript((saved) => {
      if (saved) localStorage.setItem('brewlab.theme', saved);
    }, theme);
    site.held = stylesheet();
    await page.goto(`${site.url}/terms`, { waitUntil: 'commit' });
    await painted(page);
    expect(await grounds(page)).toEqual([ground, ground]);
    // The app waits for its styles, so nothing is drawn, or even read, without them.
    await expect(page.locator('#root')).toHaveCount(0);

    site.deploy('one');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await grounds(page)).toEqual([ground, ground]);
  });
}

test('every finish has the same ground before the stylesheet as after it', async ({
  page,
  site,
}) => {
  const all = async () => {
    const seen: Record<string, string[]> = {};
    for (const theme of ['light', 'dark']) {
      for (const finish of [
        'crema',
        'sesame-walnut',
        'cherry-walnut',
        'marine-walnut',
        'woodland-walnut',
        'chocolate-maple',
        'black',
      ]) {
        await page.evaluate((look) => Object.assign(document.documentElement.dataset, look), {
          theme,
          finish,
        });
        seen[`${theme} ${finish}`] = await grounds(page);
      }
    }
    return seen;
  };
  site.held = stylesheet();
  await page.goto(`${site.url}/terms`, { waitUntil: 'commit' });
  await painted(page);
  const before = await all();
  expect(new Set(Object.values(before).flat()).size).toBeGreaterThan(10);

  site.deploy('one');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await all()).toEqual(before);
});
