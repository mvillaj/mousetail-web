import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { liveVersion } from '../version.ts';

const packageJson = (contents: string) => {
  const file = join(mkdtempSync(join(tmpdir(), 'version-')), 'package.json');
  writeFileSync(file, contents);
  return pathToFileURL(file);
};

test('reads the release version from the root package.json', () => {
  assert.match(liveVersion() ?? '', /^\d+\.\d+\.\d+$/);
  assert.equal(liveVersion(packageJson('{"version":"0.4.2"}')), '0.4.2');
});

test('says nothing rather than guess when the version is missing or unreadable', () => {
  assert.equal(liveVersion(packageJson('{"name":"x"}')), null);
  assert.equal(liveVersion(packageJson('not json')), null);
  assert.equal(liveVersion(new URL('file:///nowhere/package.json')), null);
});
