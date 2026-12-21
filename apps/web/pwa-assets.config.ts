import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

/**
 * Same output names and sizes as the `minimal-2023` preset. The only change: the maskable and
 * Apple icons are filled with the app background (`#0A0B0F`) instead of white and use no extra
 * padding, because `logo.svg` already keeps its mark inside the central 80 % safe zone.
 */
const background = '#0A0B0F';

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: {
      ...minimal2023Preset.maskable,
      padding: 0,
      resizeOptions: { fit: 'contain', background },
    },
    apple: {
      ...minimal2023Preset.apple,
      padding: 0,
      resizeOptions: { fit: 'contain', background },
    },
  },
  images: ['public/logo.svg'],
});
