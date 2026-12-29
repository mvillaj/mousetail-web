import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const CLIENT = resolve('client');

export type Build = 'one' | 'two' | 'three';
const BUILDS: Build[] = ['one', 'two', 'three'];

export const buildDir = (build: Build) => join(process.env.UPDATE_BUILDS ?? '', build);

// A page's own file, only fetched when the page is opened. Few visits open About.
export function lazyChunk(build: Build, page = 'About'): string {
  const file = readdirSync(join(buildDir(build), 'assets')).find(
    (f) => f.startsWith(`${page}-`) && f.endsWith('.js'),
  );
  if (!file) throw new Error(`No ${page} chunk in build ${build}`);
  return `/assets/${file}`;
}

// The commit is part of the app, so a different one is enough to make a different build.
export default async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'mousetail-builds-'));
  process.env.UPDATE_BUILDS = root;
  await Promise.all(
    BUILDS.map((build) =>
      run(
        'pnpm',
        // Vite allows one build of a project at a time; these share nothing but their source.
        [
          'exec',
          'vite',
          'build',
          '--bypass-lock',
          '--emptyOutDir',
          '--outDir',
          relative(CLIENT, buildDir(build)),
        ],
        { cwd: CLIENT, env: { ...process.env, GIT_SHA: build } },
      ),
    ),
  );
  return () => rmSync(root, { recursive: true, force: true });
}
