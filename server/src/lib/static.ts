import { join } from 'node:path';
import express from 'express';
import type { Express } from 'express';

// A cached service worker or manifest would pin clients to an old build.
const ALWAYS_REVALIDATE = new Set([
  '/sw.js',
  '/registerSW.js',
  '/manifest.webmanifest',
  '/index.html',
]);

// Paths the SPA fallback must never answer with index.html. A missing /assets file is a chunk from another build.
const NO_FALLBACK =
  /^\/(api\/|assets\/|sw\.js$|registerSW\.js$|workbox-[\w-]+\.js$|manifest\.webmanifest$)/;

// /assets is fingerprinted, so cached for good; the shell and service worker are not.
export function serveClient(app: Express, dist: string) {
  app.use(
    express.static(dist, {
      setHeaders(res, path) {
        const rel = path.slice(dist.length).replaceAll('\\', '/');
        if (rel.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (ALWAYS_REVALIDATE.has(rel)) {
          res.setHeader('Cache-Control', 'no-cache');
        }
        if (rel === '/manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json');
        }
      },
    }),
  );
  // Deep links get index.html; /api, assets and worker files 404 so the browser never runs HTML as script.
  app.use((req, res, next) => {
    if (NO_FALLBACK.test(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(dist, 'index.html'));
  });
}
