import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Regenerate with `pnpm --filter @brewlab/client icons`; PNGs are committed so builds never need sharp.
// The source is a full-bleed square: the OS rounds or crops it, so any padding or corner of our own shows as a border.
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    // favicon.ico is drawn from the simpler favicon-ico.svg instead; see pwa-assets.favicon.config.ts.
    transparent: { ...minimal2023Preset.transparent, padding: 0, favicons: [] },
    // The source keeps the mark inside the maskable safe zone, so no extra padding is needed.
    maskable: {
      ...minimal2023Preset.maskable,
      padding: 0,
      resizeOptions: { background: '#2E1B0F' },
    },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: '#2E1B0F' } },
  },
  images: ['public/icon.svg'],
});
