import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { pino, type DestinationStream, type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { AuthedRequest } from './auth';

// JSON to stdout, which Fly collects. LOG_PRETTY=1 (set by the dev scripts) makes it readable.
export function createLogger(destination?: DestinationStream): Logger {
  const options = {
    level: process.env.LOG_LEVEL ?? 'info',
    // Backstop: the serializers below already drop headers.
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
  };
  if (destination) return pino(options, destination);
  if (process.env.LOG_PRETTY === '1') {
    return pino({ ...options, transport: { target: 'pino-pretty' } });
  }
  return pino(options);
}

export const logger = createLogger();

// Health checks, the SPA's static files and photos would drown out the API calls.
// originalUrl, not url: a router strips its mount path from url while it handles the request.
function isQuiet(req: AuthedRequest): boolean {
  const path = req.originalUrl.split('?')[0];
  return path === '/api/health' || path.startsWith('/api/photos') || !path.startsWith('/api/');
}

// Fly's ID ties a line to its edge logs; a UUID keeps IDs unique across restarts without it.
function requestId(req: AuthedRequest): string {
  const fly = req.headers['fly-request-id'];
  return typeof fly === 'string' && fly ? fly : randomUUID();
}

// pino-http passes this the already-serialized error. body-parser puts the raw request body
// on its errors (`expose` marks them), and it MUST NOT be logged.
function serializeError(err: Record<string, unknown>) {
  if (err.expose) delete err.body;
  return err;
}

// One line per finished request. Bodies and headers MUST NOT be logged: /api/fellow/connect carries a password.
export function requestLogger(base: Logger = logger) {
  return pinoHttp<AuthedRequest, Response>({
    logger: base,
    genReqId: requestId,
    serializers: {
      req: (req: { id: unknown; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        url: req.url,
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      err: serializeError,
    },
    // Read again when the response finishes, after requireAuth has set userId.
    customProps: (req) => (req.userId ? { userId: req.userId } : {}),
    // Quiet routes are silenced only when they succeed, so their failures still reach the log.
    customLogLevel: (req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return isQuiet(req) ? 'silent' : 'info';
    },
  });
}
