import { expect, type BrowserContext, type Page } from '@playwright/test';
import { lazyChunk } from './builds';
import {
  canImport,
  countLoads,
  expectBuild,
  setVisible,
  test,
  updateDownloaded,
  visit,
  workerWaiting,
  type Site,
} from './site';

// Terms and Privacy need no account.
const PAGE = '/terms';

test('a page load gets the newest build, and is not reloaded once its worker catches up', async ({
  page,
  site,
}) => {
  await visit(page, site.url + PAGE);
  site.deploy('two');
  await page.goto(site.url + PAGE);
  await expectBuild(page, 'two');
  await updateDownloaded(page);
  await expect(page.getByText(/new version/i)).toHaveCount(0);

  const loads = countLoads(page);
  await setVisible(page, false);
  await expect.poll(() => workerWaiting(page)).toBe(false);
  await page.waitForTimeout(1000);
  expect(loads.count).toBe(0);
});

test('an open tab keeps its own build beside a newer one, then both settle on the new', async ({
  page: old,
  context,
  site,
}) => {
  await visit(old, site.url + PAGE);
  site.deploy('two');
  const newer = await context.newPage();
  await newer.goto(site.url + PAGE);
  await expectBuild(newer, 'two');
  await updateDownloaded(newer);

  // The server no longer has this file.
  expect(await canImport(old, lazyChunk('one'))).toBe(true);
  await setVisible(old, false);
  await old.waitForTimeout(500);
  await expectBuild(old, 'one');

  await setVisible(newer, false);
  await expectBuild(old, 'two');
  await expectBuild(newer, 'two');
});

test('a page newer than its worker has its files offline, even after another deploy', async ({
  page,
  context,
  site,
}) => {
  await visit(page, site.url + PAGE);
  site.deploy('two');
  await page.goto(site.url + PAGE);
  await updateDownloaded(page);
  site.deploy('three');
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const replaced = registration?.waiting;
    await registration?.update();
    while (registration?.waiting === replaced || !registration?.waiting) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });
  await context.setOffline(true);
  await expectBuild(page, 'two');
  expect(await canImport(page, lazyChunk('two'))).toBe(true);

  // Offline, a reload opens the worker's own build, whole.
  await page.reload();
  await expectBuild(page, 'one');
  expect(await canImport(page, lazyChunk('one'))).toBe(true);
});

test('unsaved work holds an update back until it is gone', async ({ page, site }) => {
  await visit(page, site.url + PAGE);
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.id = 'unsaved';
    document.body.append(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  site.deploy('two');
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update();
  });
  await updateDownloaded(page);
  const loads = countLoads(page);
  await setVisible(page, false);
  await page.waitForTimeout(1000);
  expect(loads.count).toBe(0);
  expect(await workerWaiting(page)).toBe(true);

  await page.evaluate(() => document.getElementById('unsaved')?.remove());
  await setVisible(page, true);
  await setVisible(page, false);
  await expectBuild(page, 'two');
});

test('a first visit is brought up to date too', async ({ page, site }) => {
  // Never reloaded, so it began with no worker at all.
  await visit(page, site.url + PAGE);
  site.deploy('two');
  expect(await canImport(page, lazyChunk('one'))).toBe(true);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update();
  });
  await updateDownloaded(page);
  await setVisible(page, false);
  await expectBuild(page, 'two');
});

// Leaves a page on build one, in view, under build two's worker.
async function takenOverInView(page: Page, context: BrowserContext, site: Site) {
  // As Shift+Reload does: the page has no worker, so nothing keeps a new one waiting.
  const loaded = page.waitForEvent('load');
  await (await context.newCDPSession(page)).send('Page.reload', { ignoreCache: true });
  await loaded;
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

  site.deploy('two');
  const loads = countLoads(page);
  await page.evaluate(async () => {
    const takenOver = new Promise((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
    );
    await (await navigator.serviceWorker.getRegistration())?.update();
    await takenOver;
  });
  return loads;
}

const openPrivacy = (page: Page) =>
  page.getByRole('main').getByRole('link', { name: 'privacy policy' }).click();
const privacyPage = (page: Page) => page.getByRole('heading', { level: 1, name: 'Privacy policy' });

test('a page left behind by its worker still opens pages it had not loaded', async ({
  page,
  context,
  site,
}) => {
  await visit(page, site.url + PAGE);
  await takenOverInView(page, context, site);
  // Activated, so the worker has dropped build one's files.
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  await openPrivacy(page);
  await expect(privacyPage(page)).toBeVisible();
  await expectBuild(page, 'two');
});

test('a page left behind keeps unsaved work until its owner reloads', async ({
  page,
  context,
  site,
}) => {
  await visit(page, site.url + PAGE);
  const loads = await takenOverInView(page, context, site);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  await page.evaluate(() => {
    const field = document.createElement('input');
    document.body.append(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await openPrivacy(page);
  const notice = page.getByRole('alert').filter({ hasText: "This page didn't load" });
  await expect(notice).toBeVisible();
  expect(loads.count).toBe(0);
  await notice.getByRole('button', { name: 'Reload' }).click();
  await expect(privacyPage(page)).toBeVisible();
  await expectBuild(page, 'two');
});

test('a page whose build was replaced before it was saved still opens pages it had not loaded', async ({
  page,
  site,
}) => {
  await visit(page, site.url + PAGE);
  site.deploy('two');
  site.held = lazyChunk('two', 'Privacy');
  await page.goto(site.url + PAGE);
  await expectBuild(page, 'two');
  site.deploy('three');
  await openPrivacy(page);
  await expect(privacyPage(page)).toBeVisible();
  await expectBuild(page, 'three');
});

test('a hard-refreshed page is not reloaded in view when a new worker takes over', async ({
  page,
  context,
  site,
}) => {
  await visit(page, site.url + PAGE);
  const loads = await takenOverInView(page, context, site);
  await page.waitForTimeout(1000);
  expect(loads.count).toBe(0);
  await expectBuild(page, 'one');

  await setVisible(page, false);
  await expectBuild(page, 'two');
});

test('coming back to an open app finds a release', async ({ page, site }) => {
  await visit(page, site.url + PAGE);
  site.deploy('two');
  await page.evaluate(() => {
    const later = Date.now() + 2 * 60 * 60 * 1000;
    Date.now = () => later;
  });
  await setVisible(page, true);
  await updateDownloaded(page);
});

test('closing every tab lets the new worker in', async ({ page, context, site }) => {
  await visit(page, site.url + PAGE);
  site.deploy('two');
  await page.goto(site.url + PAGE);
  await updateDownloaded(page);
  await page.close();
  await context.setOffline(true);
  await expect(async () => {
    const next = await context.newPage();
    await next.goto(site.url + PAGE);
    await expectBuild(next, 'two').finally(() => next.close());
  }).toPass({ timeout: 15_000 });
});

for (const pages of ['error', 'silent', 'stalled'] as const) {
  test(`a server that is ${pages} gets the build on the device`, async ({ page, site }) => {
    await visit(page, site.url + PAGE);
    site.deploy('two');
    site.pages = pages;
    const asked = Date.now();
    await page.goto(site.url + PAGE);
    await expectBuild(page, 'one');
    // Three seconds for the server, and some for the page.
    expect(Date.now() - asked).toBeLessThan(6000);
  });
}

test('an evicted cache falls back to the server', async ({ page, site }) => {
  await visit(page, site.url + PAGE);
  await page.evaluate(async () => {
    for (const name of await caches.keys()) await caches.delete(name);
  });
  site.deploy('two');
  await page.goto(site.url + PAGE);
  await expectBuild(page, 'two');
  expect(await canImport(page, lazyChunk('two'))).toBe(true);
});
