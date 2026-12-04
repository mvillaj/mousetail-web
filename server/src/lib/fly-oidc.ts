import { request } from 'node:http';

// Where Fly exposes its Machines API inside every Machine.
export const FLY_API_SOCKET = '/.fly/api';

// The Claude Console federation rule matches this exact value; change both together.
export const FEDERATION_AUDIENCE = 'https://api.anthropic.com';

// Fresh per call: Anthropic accepts each Fly token's `jti` only once, so a token file at boot won't work.
export function flyIdentityToken(
  socketPath = FLY_API_SOCKET,
  audience = FEDERATION_AUDIENCE,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path: '/v1/tokens/oidc',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        timeout: 5_000,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          const token = body.trim();
          if (res.statusCode !== 200) {
            reject(new Error(`Fly OIDC token request failed (${res.statusCode}): ${token}`));
          } else if (token.split('.').length !== 3) {
            // Never echo the body: it may be a token after all.
            reject(new Error('Fly OIDC token endpoint returned something other than a JWT'));
          } else {
            resolve(token);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Fly OIDC token request timed out')));
    req.on('error', reject);
    req.end(JSON.stringify({ aud: audience }));
  });
}
