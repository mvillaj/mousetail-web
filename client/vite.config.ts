/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { brotliCompressSync, constants as zlib } from 'node:zlib';
import { dirname, join } from 'node:path';
import { defineConfig, preprocessCSS, type Plugin, type ResolvedConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { DROP, WORD } from './src/components/brandMark.ts';

// Shared with index.html, which cannot import it.
const DESCRIPTION =
  'A shot log and dial-in coach for espresso at home, with pressure-profile editing for the Fellow Espresso Series 1.';

// Read from the installed SDK so the exact clerk-js URL skips Clerk's uncached redirect and stays in step with the SDK.
function clerkJsVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const react = dirname(require.resolve('@clerk/clerk-react/package.json'));
    const runtime = join(
      createRequireFrom(react).resolve('@clerk/shared/package.json'),
      '../dist/runtime',
    );
    for (const file of readdirSync(runtime).filter((f) => /^versionSelector-.*\.mjs$/.test(f))) {
      const match = /packageVersion = "(\d+\.\d+\.\d+)"/.exec(
        readFileSync(join(runtime, file), 'utf8'),
      );
      if (match) return match[1];
    }
  } catch {
    // Fall through to the warning.
  }
  console.warn('[mousetail] Could not find the clerk-js version; Clerk will pick its own.');
  return '';
}

// The app's release version lives in the root package.json; see README "Releasing".
function appVersion(): string {
  const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  return typeof root.version === 'string' ? root.version : '';
}

// Fly builds without .git, so CI passes GIT_SHA; local builds ask git. Read once, so a dev server keeps its start commit.
function appCommit(): string {
  if (process.env.GIT_SHA) return process.env.GIT_SHA.slice(0, 7);
  const head = git('rev-parse', 'HEAD').slice(0, 7);
  if (!head) return '';
  // Edits not yet committed: the build is not exactly that commit.
  return git('status', '--porcelain', '--untracked-files=no') ? `${head}-dirty` : head;
}

// Empty when git or the repo is missing; its stderr would read like a build failure.
function git(...args: string[]): string {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function createRequireFrom(dir: string) {
  return createRequire(join(dir, 'package.json'));
}

// The first text waits on Clerk, so preloading the latin faces avoids a fallback swap. Build only: hashed names exist after emit.
function preloadFonts(): Plugin {
  const FACES = /\/assets\/fonts\/(fraunces|figtree|red-hat-mono)-latin\.woff2$/;
  return {
    name: 'mousetail:preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.values(ctx.bundle ?? {}).filter(
          (f) => f.type === 'asset' && f.originalFileNames.some((n) => FACES.test(n)),
        );
        return files.map((f) => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            href: `/${f.fileName}`,
            as: 'font',
            type: 'font/woff2',
            crossorigin: '',
          },
          injectTo: 'head',
        }));
      },
    },
  };
}

// ClerkProvider only adds the clerk-js script after the app bundle runs; preloading it lets both download at once.
// The URL and crossorigin MUST match what Clerk inserts, or the browser fetches it twice.
function preloadClerkJs(version: string): Plugin {
  let href = '';
  return {
    name: 'mousetail:preload-clerk-js',
    configResolved(config) {
      href = clerkJsUrl(config.env.VITE_CLERK_PUBLISHABLE_KEY, version);
    },
    transformIndexHtml() {
      if (!href) return [];
      return [
        {
          tag: 'link',
          // Clerk loads the script with crossOrigin "anonymous".
          attrs: { rel: 'preload', as: 'script', href, crossorigin: 'anonymous' },
          injectTo: 'head',
        },
      ];
    },
  };
}

// Asks Clerk's own URL builder, given the same options main.tsx passes ClerkProvider. Options added there MUST be added here.
function clerkJsUrl(publishableKey: unknown, version: string): string {
  if (typeof publishableKey !== 'string' || !publishableKey || !version) return '';
  try {
    const require = createRequire(import.meta.url);
    const react = dirname(require.resolve('@clerk/clerk-react/package.json'));
    const shared: unknown = createRequireFrom(react)('@clerk/shared/loadClerkJsScript');
    if (
      shared &&
      typeof shared === 'object' &&
      'clerkJsScriptUrl' in shared &&
      typeof shared.clerkJsScriptUrl === 'function'
    ) {
      const url: unknown = shared.clerkJsScriptUrl({ publishableKey, clerkJSVersion: version });
      if (typeof url === 'string') return url;
    }
  } catch {
    // Fall through to the warning.
  }
  console.warn('[mousetail] Could not build the clerk-js URL; it will not be preloaded.');
  return '';
}

// Cloudflare's own Brotli sends the main bundle larger than its gzip would. The server sends these instead.
function precompressAssets(): Plugin {
  let outDir = '';
  return {
    name: 'mousetail:precompress-assets',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (!/^assets\/.+\.(js|css)$/.test(fileName)) continue;
        const path = join(outDir, fileName);
        const compressed = brotliCompressSync(readFileSync(path), {
          params: {
            [zlib.BROTLI_PARAM_QUALITY]: zlib.BROTLI_MAX_QUALITY,
            [zlib.BROTLI_PARAM_MODE]: zlib.BROTLI_MODE_TEXT,
          },
        });
        writeFileSync(`${path}.br`, compressed);
      }
    },
  };
}

// The tokens the ground is made of, and the launch screen's ink on it, from every rule that sets one.
async function groundTokens(config: ResolvedConfig): Promise<string> {
  const file = join(config.root, 'src/styles/app/_tokens.scss');
  const { code } = await preprocessCSS(readFileSync(file, 'utf8'), file, config);
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .map((rule) => rule.split('{').slice(-2))
    .map(([selector, body = '']) => ({
      selector: selector.trim(),
      set: body.match(/(?:--(?:ground|body|bg|text)|color-scheme)\s*:[^;]+;/g) ?? [],
    }))
    .filter(({ set }) => set.length > 0)
    .map(({ selector, set }) => `${selector}{${set.join('')}}`)
    .join('\n');
}

// Gives the page its own ground from the first paint, not the browser's white until the stylesheet lands.
function groundFirst(): Plugin[] {
  const slot = '/* ground tokens */';
  // Draws nothing. Safari stays white until a page has some content, and a background alone is none.
  const content =
    '<svg width="64" height="64" aria-hidden="true" style="position:absolute;top:0;left:0;pointer-events:none"></svg>';
  let config: ResolvedConfig;
  return [
    {
      name: 'mousetail:ground-tokens',
      configResolved(resolved) {
        config = resolved;
      },
      transformIndexHtml: {
        order: 'pre',
        async handler(html) {
          if (!html.includes(slot)) throw new Error(`index.html has no ${slot}`);
          const tokens = await groundTokens(config);
          return html.replace(slot, () => tokens);
        },
      },
    },
    {
      // A browser paints nothing at all while a stylesheet in the head loads. In the body one holds back
      // only what follows it: the launch screen and the app. Safari would run the app without waiting for
      // it, unstyled, so a script follows: every browser stops reading the page there until styles are in.
      name: 'mousetail:stylesheet-in-body',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          const link = /<link rel="stylesheet"[^<>]*>/.exec(html)?.[0];
          if (!link) throw new Error('The built page has no stylesheet link to move');
          return html
            .replace(link, '')
            .replace('<body>', () => `<body>${content}${link}<script>0</script>`);
        },
      },
    },
  ];
}

// The wordmark the installed app shows until React draws more than the bare ground. In the HTML, so it
// paints before any script loads; index.html styles it.
function launchScreen(): Plugin {
  return {
    name: 'mousetail:launch-screen',
    transformIndexHtml() {
      return [
        {
          tag: 'div',
          attrs: { id: 'launch', 'aria-hidden': 'true' },
          children: [
            {
              tag: 'svg',
              attrs: { viewBox: '0 0 1289 292' },
              children: [
                { tag: 'path', attrs: { class: 'launch-drop', d: DROP } },
                { tag: 'path', attrs: { d: WORD, 'fill-rule': 'evenodd' } },
              ],
            },
          ],
          injectTo: 'body-prepend',
        },
      ];
    },
  };
}

const CLERK_JS_VERSION = clerkJsVersion();

export default defineConfig({
  define: {
    __CLERK_JS_VERSION__: JSON.stringify(CLERK_JS_VERSION),
    __APP_VERSION__: JSON.stringify(appVersion()),
    __APP_COMMIT__: JSON.stringify(appCommit()),
  },
  plugins: [
    // The React Compiler memoizes at build time, so the app writes no useMemo, useCallback or memo.
    react({ babel: { plugins: ['babel-plugin-react-compiler'] } }),
    preloadFonts(),
    preloadClerkJs(CLERK_JS_VERSION),
    precompressAssets(),
    launchScreen(),
    groundFirst(),
    VitePWA({
      // Prompt, not auto: a reload mid-form throws the shot away. useBackgroundUpdate picks a safe moment.
      registerType: 'prompt',
      // No worker in dev or Playwright, so a cached shell never masks a change.
      devOptions: { enabled: false },
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Mousetail',
        short_name: 'Mousetail',
        description: DESCRIPTION,
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // The light crema ground: the theme everyone opens on until they pick.
        background_color: '#f2ebe3',
        theme_color: '#f2ebe3',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webp,woff2}'],
        // Cache the WebP so the splash works offline; the JPEG fallback is for browsers without WebP.
        // Sources the icon PNGs and favicon.ico are drawn from; no page loads them.
        globIgnores: ['**/pour-*.jpg', 'icon.svg', 'favicon-ico.svg'],
        cleanupOutdatedCaches: true,
        // A first visit is held to its own build too: unclaimed, a release mid-visit would drop its files.
        clientsClaim: true,
        // Page loads are answered below, server first. Either default would answer them from the cache.
        directoryIndex: null,
        navigateFallback: null,
        // Workbox copies these functions into sw.js as text, so they MUST NOT use anything from this file.
        runtimeCaching: [
          {
            // API responses are per-user: a signed-out phone must not read the last account's shots.
            urlPattern: ({ request, sameOrigin, url }) =>
              request.mode === 'navigate' && sameOrigin && !url.pathname.startsWith('/api/'),
            // Not NetworkFirst: its cached page could be a build whose scripts this worker doesn't hold.
            handler: 'NetworkOnly',
            options: {
              precacheFallback: { fallbackURL: '/index.html' },
              plugins: [
                {
                  requestWillFetch: async ({ request }) => {
                    const slow = new AbortController();
                    setTimeout(() => slow.abort(), 3000);
                    return new Request(request, { signal: slow.signal });
                  },
                  fetchDidSucceed: async ({ response }) => {
                    // A redirect the browser follows itself; it can't be read or rebuilt.
                    if (response.type === 'opaqueredirect') return response;
                    // The server restarts on a deploy.
                    if (response.status >= 500) throw new Error(`Server error ${response.status}`);
                    // Read to the end within the three seconds, so a stalled page falls back as well.
                    return new Response(await response.blob(), response);
                  },
                },
              ],
            },
          },
          {
            // A page newer than its worker: its files are in the cache of the worker still waiting.
            urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: async ({ request }) => (await caches.match(request)) ?? fetch(request),
          },
          {
            // Exact-version clerk-js files never change, so the cache is always right.
            urlPattern: ({ url }) => /^\/npm\/@clerk\/clerk-js@\d+\.\d+\.\d+\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'clerk-js',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
    }),
  ],
  // Share the repo-root .env with the server.
  envDir: '..',
  // React, Base UI, Clerk and the shell need about 790 kB on every page. Just above that, so real growth still warns.
  build: { chunkSizeWarningLimit: 850 },
  // A TypeScript-source workspace package must go through Vite's transform, not pre-bundling.
  optimizeDeps: { exclude: ['@brewlab/shared'] },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.API_URL ?? 'http://localhost:4000', changeOrigin: true },
    },
  },
  test: {
    // The virtual module exists only in a Vite build; tests get a stand-in vi.mock can replace.
    alias: {
      'virtual:pwa-register/react': new URL('./src/test/pwa-register.ts', import.meta.url).pathname,
    },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
