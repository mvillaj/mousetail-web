import { join } from 'node:path';
import express from 'express';
import type { Express } from 'express';
import { assetLimiter } from './limits.ts';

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

const IMMUTABLE = 'public, max-age=31536000, immutable';

// The build writes a maximum-strength .br beside each script and stylesheet; Cloudflare's own Brotli is weaker than its gzip.
const PRECOMPRESSED_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

// /assets is fingerprinted, so cached for good; the shell and service worker are not.
export function serveClient(app: Express, dist: string) {
  // The limiter runs first for every asset, so it covers the plain files next() falls through to as well.
  app.use('/assets', assetLimiter, (req, res, next) => {
    const type = PRECOMPRESSED_TYPES[req.path.slice(req.path.lastIndexOf('.'))];
    if (!type || !req.acceptsEncodings('br')) return next();
    res.sendFile(
      `${req.path.slice(1)}.br`,
      {
        // root makes send refuse a path that climbs out of /assets.
        root: join(dist, 'assets'),
        cacheControl: false,
        headers: {
          'Content-Type': type,
          'Content-Encoding': 'br',
          'Cache-Control': IMMUTABLE,
          Vary: 'Accept-Encoding',
        },
      },
      // No .br for this file: the plain one below answers.
      (err) => (err && !res.headersSent ? next() : undefined),
    );
  });
  app.use(
    express.static(dist, {
      setHeaders(res, path) {
        const rel = path.slice(dist.length).replaceAll('\\', '/');
        if (rel.startsWith('/assets/')) {
          res.setHeader('Cache-Control', IMMUTABLE);
          res.setHeader('Vary', 'Accept-Encoding');
        } else if (ALWAYS_REVALIDATE.has(rel)) {
          // Cloudflare caches scripts, and turns their no-cache into hours for the browser. It leaves private alone.
          res.setHeader('Cache-Control', rel.endsWith('.js') ? 'private, no-cache' : 'no-cache');
        }
        if (rel === '/manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json');
        }
      },
    }),
  );
  // Deep links get index.html; /api, assets and worker files 404 so the browser never runs HTML as script.
  app.use((req, res, next) => {
    if (NO_FALLBACK.test(req.path)) {
      // Unmarked, Cloudflare and the browser keep the 404 for hours, past the deploy that adds the file.
      if (!req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
      return next();
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(dist, 'index.html'));
  });
}
