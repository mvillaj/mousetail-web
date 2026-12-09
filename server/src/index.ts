import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { clerkMiddleware } from '@clerk/express';
import { globalLimiter, photoLimiter } from './lib/limits';
import { encryptionConfigured } from './lib/crypto';
import { errorResponse } from './lib/http';
import { logger, requestLogger } from './lib/logger';
import { serveClient } from './lib/static';
import './lib/db';
import { authRouter } from './routes/auth';
import { changelogRouter } from './routes/changelog';
import { coffeeRouter } from './routes/coffees';
import { fellowRouter } from './routes/fellow';
import { grinderRouter } from './routes/grinders';
import { machineRouter } from './routes/machines';
import { photoRouter } from './routes/photos';
import { aiRouter } from './routes/ai';
import { profileRouter } from './routes/profiles';
import { shotRouter } from './routes/shots';

const PORT = Number(process.env.PORT ?? 4000);
// Containers need 0.0.0.0; localhost is unreachable from outside and fails the health check.
const HOST = process.env.HOST ?? '0.0.0.0';
const app = express();

// Trust exactly one hop (Fly). Rate limiters key on Fly-Client-IP instead; see clientAddress.
app.set('trust proxy', 1);

// Production serves the SPA same-origin; only local dev (Vite on :5173) needs CORS.
const corsOrigins = process.env.CORS_ORIGINS?.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors({
    origin: corsOrigins?.length
      ? corsOrigins
      : process.env.NODE_ENV === 'production'
        ? false
        : ['http://localhost:5173'],
  }),
);

app.use(requestLogger());
app.use(express.json({ limit: '1mb' }));

// Before clerkMiddleware: a misconfigured auth provider must not fail the liveness probe.
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, node: process.version });
});

// Before the global limiter: one page loads hundreds of photos. photoLimiter covers them.
app.use('/api/photos', photoLimiter, photoRouter);

// After /api/health so a flood can't fail the liveness probe; scoped to /api so static assets don't burn the budget.
app.use('/api', globalLimiter);

// MUST run before any router, including those behind optionalAuth.
app.use(clerkMiddleware());

app.use('/api/auth', authRouter);
app.use('/api/grinders', grinderRouter);
app.use('/api/machines', machineRouter);
app.use('/api/ai', aiRouter);
app.use('/api/coffees', coffeeRouter);
app.use('/api/shots', shotRouter);
app.use('/api/profiles', profileRouter);
app.use('/api/fellow', fellowRouter);
app.use('/api/changelog', changelogRouter);

// Serve the built SPA same-origin; skipped without client/dist so `pnpm dev` leaves it to Vite.
const here = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = process.env.BREWLAB_CLIENT_DIST ?? resolve(here, '../../client/dist');

if (existsSync(CLIENT_DIST)) serveClient(app, CLIENT_DIST);

app.use((req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // The request logger writes it with the stack on the request's own line.
  res.err = err;
  const { status, body } = errorResponse(err);
  res.status(status).json(body);
});

// Warn, don't refuse to boot: only the Fellow flow needs the key.
if (!encryptionConfigured()) {
  logger.warn(
    'BREWLAB_ENCRYPTION_KEY is not set. Connecting a Fellow account will fail until it is. ' +
      'Generate one with `openssl rand -base64 32`.',
  );
}

app.listen(PORT, HOST, () => {
  console.log(`  API      http://localhost:${PORT}`);
});
