import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { oidcFederationProvider } from '@anthropic-ai/sdk/lib/credentials/oidc-federation';
import { FLY_API_SOCKET, flyIdentityToken } from './fly-oidc.ts';

// Lazy so the app runs without a key; the AI features then report themselves unavailable.
let client: Anthropic | null = null;

type Env = Record<string, string | undefined>;

// Checks the SDK's credential sources in its own precedence, since the client only fails at request time. `fly-federation` is ours.
export type CredentialSource = 'key' | 'federation' | 'fly-federation' | 'profile';

export function credentialSource(
  env: Env = process.env,
  exists: (path: string) => boolean = existsSync,
): CredentialSource | null {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) return 'key';
  if (
    env.ANTHROPIC_FEDERATION_RULE_ID &&
    env.ANTHROPIC_ORGANIZATION_ID &&
    env.ANTHROPIC_SERVICE_ACCOUNT_ID
  ) {
    if (env.ANTHROPIC_IDENTITY_TOKEN_FILE || env.ANTHROPIC_IDENTITY_TOKEN) return 'federation';
    if (exists(FLY_API_SOCKET)) return 'fly-federation';
  }
  // Test the credentials subdirectory: the parent survives a logout.
  const configDir = env.ANTHROPIC_CONFIG_DIR ?? join(homedir(), '.config', 'anthropic');
  return exists(join(configDir, 'credentials')) ? 'profile' : null;
}

export function aiEnabled(): boolean {
  return credentialSource() !== null;
}

// Federation against Fly's OIDC issuer, minting a fresh Fly token per exchange.
export function flyFederatedClient(
  env: Env = process.env,
  identityToken: () => Promise<string> = () => flyIdentityToken(),
): Anthropic {
  const baseURL = env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';
  return new Anthropic({
    baseURL,
    // Explicit, or the SDK reads ANTHROPIC_API_KEY and ignores `credentials`.
    apiKey: null,
    authToken: null,
    credentials: oidcFederationProvider({
      identityTokenProvider: identityToken,
      federationRuleId: env.ANTHROPIC_FEDERATION_RULE_ID!,
      organizationId: env.ANTHROPIC_ORGANIZATION_ID!,
      serviceAccountId: env.ANTHROPIC_SERVICE_ACCOUNT_ID,
      workspaceId: env.ANTHROPIC_WORKSPACE_ID,
      baseURL,
      fetch,
    }),
  });
}

export function aiClient(): Anthropic {
  const source = credentialSource();
  if (!source) throw new Error('No Anthropic credentials available on the server.');
  client ??= source === 'fly-federation' ? flyFederatedClient() : new Anthropic();
  return client;
}

// Sonnet at medium effort matched Opus on both bounded routes at a quarter of the cost. Revisit ai-budget.ts on change.
export const AI_MODEL = 'claude-sonnet-5-5';

// Explicit because the default moves between models; `low` dropped stated altitude ranges.
export const AI_EFFORT = 'medium';

// Reruns a classifier-declined request on a fallback model; needs `client.beta.messages`.
export const AI_FALLBACK: Pick<Anthropic.Beta.MessageCreateParams, 'betas' | 'fallbacks'> = {
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
};

// A 403 `billing_error` means top up; `permission_error` shares the status but means a wrong key.
export function isOutOfCredit(err: unknown): boolean {
  return err instanceof Anthropic.PermissionDeniedError && err.type === 'billing_error';
}

// Shown next to the disabled controls so the reason is never a mystery.
export function aiUnavailableReason(): string | undefined {
  return aiEnabled()
    ? undefined
    : 'Set ANTHROPIC_API_KEY (or workload identity federation) on the server and restart it to enable this.';
}
