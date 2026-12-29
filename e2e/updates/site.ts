import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { buildDir, type Build } from './builds';

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

export interface Site {
  url: string;
  // Replaces what the server holds, as a deploy does: the last build's files are gone.
  deploy: (build: Build) => void;
  // How it answers page loads. `stalled` sends headers and never finishes.
  pages: 'ok' | 'error' | 'silent' | 'stalled';
  // A file it doesn't answer for until the next deploy, so a worker needing it can't finish installing.
  held: string | null;
}

export const test = base.extend<{ site: Site }>({
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use) => {
    let live: Build = 'one';
    let deployed = Promise.withResolvers<void>();
    const server = createServer(async (req, res) => {
      const { pathname } = new URL(req.url ?? '/', 'http://site');
      if (pathname.startsWith('/api/')) return res.writeHead(401).end('{}');
      if (pathname === site.held) await deployed.promise;
      const file = join(buildDir(live), pathname);
      const isFile = extname(pathname) !== '' && existsSync(file);
      if (!isFile && pathname.startsWith('/assets/')) return res.writeHead(404).end();
      if (!isFile && site.pages === 'silent') return;
      if (!isFile && site.pages === 'error') return res.writeHead(502).end('Bad gateway');
      const path = isFile ? file : join(buildDir(live), 'index.html');
      res.writeHead(200, {
        'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
        // Never from the browser's own cache, which would hide a file the worker had lost.
        'cache-control': 'no-store',
      });
      if (!isFile && site.pages === 'stalled') return res.write('<!doctype html>');
      res.end(readFileSync(path));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const site: Site = {
      url: `http://localhost:${(server.address() as AddressInfo).port}`,
      deploy: (build) => {
        live = build;
        site.held = null;
        deployed.resolve();
        deployed = Promise.withResolvers();
      },
      pages: 'ok',
      held: null,
    };
    await use(site);
    server.closeAllConnections();
    server.close();
  },
});

const entryOf = (build: Build) =>
  /<script type="module"[^>]* src="([^"]+)"/.exec(
    readFileSync(join(buildDir(build), 'index.html'), 'utf8'),
  )?.[1];

// The page runs this build, and has drawn.
export async function expectBuild(page: Page, build: Build) {
  await expect(page.locator('script[type="module"][src]').first()).toHaveAttribute(
    'src',
    entryOf(build) ?? 'missing',
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

// Opens a page and waits until its worker controls it, with the whole build on the device.
export async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
}

export const workerWaiting = (page: Page) =>
  page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting != null);

// A new worker has its whole build and has told the page. Workbox tells it a moment after it waits.
export async function updateDownloaded(page: Page) {
  await expect.poll(() => workerWaiting(page), { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(1000);
}

// Headless pages always count as visible.
export async function setVisible(page: Page, visible: boolean) {
  await page.evaluate(
    (state) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    },
    visible ? 'visible' : 'hidden',
  );
}

export function countLoads(page: Page) {
  const loads = { count: 0 };
  page.on('load', () => {
    loads.count += 1;
  });
  return loads;
}

export const canImport = (page: Page, chunk: string) =>
  page.evaluate(
    (url) =>
      import(url).then(
        () => true,
        () => false,
      ),
    chunk,
  );
