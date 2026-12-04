// 424, not 502/504: Cloudflare replaces those with an HTML page and our JSON `error` is lost.
export const UPSTREAM_FAILED = 424;

// What a user sees when something breaks on our side. The details go to the log.
export const GENERIC_SERVER_ERROR = 'Something went wrong on our side. Try again in a moment.';

// The bits of an Express/body-parser error the handler reads.
interface HttpishError extends Error {
  status?: number;
  statusCode?: number;
  expose?: boolean;
}

// A 5xx never echoes its message, which can name env vars or paths; a 4xx marked safe keeps its own.
export function errorResponse(err: HttpishError): { status: number; body: { error: string } } {
  const status = err.status ?? err.statusCode ?? 500;
  if (status >= 400 && status < 500 && err.expose) {
    return { status, body: { error: err.message } };
  }
  return { status: 500, body: { error: GENERIC_SERVER_ERROR } };
}
