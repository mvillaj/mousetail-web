#!/usr/bin/env node
// Starts a release: branches chore/release-X.Y.Z from origin/main and bumps the root version.
// Usage: pnpm release:branch <minor|patch|X.Y.Z>

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const packageFile = fileURLToPath(new URL('../package.json', import.meta.url));

// A fixed path, so a stray `git` earlier in PATH can't run instead.
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8' }).trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

function nextVersion(current, bump) {
  const [major, minor, patch] = current.split('.').map(Number);
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  // Rebuilt from numbers, so no raw argument text reaches git.
  const [exactMajor, exactMinor, exactPatch] = bump.split('.').map(Number);
  return `${exactMajor}.${exactMinor}.${exactPatch}`;
}

const bump = process.argv[2] ?? '';
if (!/^(minor|patch|\d+\.\d+\.\d+)$/.test(bump)) {
  fail('Usage: pnpm release:branch <minor|patch|X.Y.Z>');
}
// Uncommitted edits would follow the switch onto the release branch.
if (git('status', '--porcelain', '--untracked-files=no')) {
  fail('Commit or stash your changes first.');
}

try {
  git('fetch', 'origin', 'main');
  const { version: current } = JSON.parse(git('show', 'origin/main:package.json'));
  const version = nextVersion(current, bump);
  if (version === current) fail(`main is already at ${current}.`);

  const branch = `chore/release-${version}`;
  git('switch', '--no-track', '-c', branch, 'origin/main');

  // Replaces the one line, so the rest of the file keeps its formatting.
  const source = readFileSync(packageFile, 'utf8');
  writeFileSync(packageFile, source.replace(`"version": "${current}"`, `"version": "${version}"`));
  console.log(`${current} -> ${version} on ${branch}. Not committed.`);
} catch (error) {
  // Git has already printed its own message.
  if (typeof error.status === 'number') process.exit(error.status);
  throw error;
}
