import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Request } from 'express';
import type { AuthedRequest } from './auth';
import { isCloudflareEdge } from './cloudflare.ts';

// ipKeyGenerator normalises IPv6 to a /56 so a client can't walk its subnet for fresh buckets.
export function keyByUserOrIp(req: Request): string {
  const userId = (req as AuthedRequest).userId;
  return userId ? `user:${userId}` : keyByIp(req);
}

// The address alone, for routes that run before there is a user to key on.
export function keyByIp(req: Request): string {
  return ipKeyGenerator(clientAddress(req));
}

// Fly-Client-IP is set by Fly's proxy; CF-Connecting-IP is believed only from a Cloudflare edge. req.ip off Fly.
export function clientAddress(req: Request): string {
  const connected = req.get('fly-client-ip')?.trim();
  if (!connected) return req.ip ?? '';
  const visitor = req.get('cf-connecting-ip')?.trim();
  return visitor && isCloudflareEdge(connected) ? visitor : connected;
}

const message = (error: string) => ({ error });

// 600 per 15 minutes unless BREWLAB_GLOBAL_RATE_LIMIT overrides; e2e raises it, being one address.
export function globalLimit(raw = process.env.BREWLAB_GLOBAL_RATE_LIMIT): number {
  const n = Number(raw);
  return raw?.trim() && Number.isInteger(n) && n > 0 ? n : 600;
}

// Blunt flood protection; the per-route limits do the work.
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: globalLimit(),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: keyByUserOrIp,
  message: message('Too many requests. Try again shortly.'),
});

// Own budget: Explore shows up to 200 photos. Per address only, since /api/photos runs before Clerk.
export const photoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: keyByIp,
  message: message('Too many requests. Try again shortly.'),
});

// Cloudflare answers most asset requests; a service worker install fetches every file at once, so the budget is wide.
export const assetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: keyByIp,
  message: message('Too many requests. Try again shortly.'),
});

// Unlimited, this route would be a credential-stuffing relay against Fellow from our IP.
export const fellowConnectLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: keyByUserOrIp,
  skipSuccessfulRequests: true,
  message: message('Too many connection attempts. Wait a few minutes and try again.'),
});

// A backstop against loops; ai-budget.ts is what bounds the bill.
export const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: keyByUserOrIp,
  message: message('That is a lot of model calls in an hour. Try again later.'),
});
