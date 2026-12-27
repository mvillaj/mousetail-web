// The exact clerk-js version, read from the installed Clerk SDK at build time (vite.config.ts).
declare const __CLERK_JS_VERSION__: string;
// The root package.json version and the short commit, baked in at build time (vite.config.ts).
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

// Chromium only, so TypeScript's DOM types leave it out.
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}
interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}
