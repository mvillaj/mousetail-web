import { defineConfig } from '@vite-pwa/assets-generator/config';

// Only favicon.ico. It is a fixed raster that can't follow the theme like the transparent favicon.svg,
// so it is drawn from favicon-ico.svg: the same tab-sized drawing on the dark tile.
export default defineConfig({
  preset: {
    transparent: { sizes: [], padding: 0, favicons: [[48, 'favicon.ico']] },
    maskable: { sizes: [] },
    apple: { sizes: [] },
  },
  images: ['public/favicon-ico.svg'],
});
