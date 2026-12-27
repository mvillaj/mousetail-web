import type { Page } from '@playwright/test';

// Playwright can't launch from a home screen, so the page is told it was.
export async function asInstalledApp(page: Page) {
  await page.addInitScript(() => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = matchMedia(query);
      if (query === '(display-mode: standalone)') {
        Object.defineProperty(list, 'matches', { value: true });
      }
      return list;
    };
  });
}
