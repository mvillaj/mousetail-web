import { readFileSync } from 'node:fs';

// The release version deployed with this server: the root package.json, copied into the image.
export function liveVersion(
  packageJson: URL = new URL('../../../package.json', import.meta.url),
): string | null {
  try {
    const { version } = JSON.parse(readFileSync(packageJson, 'utf8')) as { version?: unknown };
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}
