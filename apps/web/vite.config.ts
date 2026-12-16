import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * libarchive.js's worker (`dist/worker-bundle.js`, imported with `?url` by the import worker) loads
 * `new URL('libarchive.wasm', import.meta.url)`, i.e. a file next to itself. The dev server serves
 * it from `node_modules`; in a build the worker lands in `assets/`, so copy the WASM there under its
 * original name.
 */
function libarchiveWasm(): Plugin {
  return {
    name: 'estante:libarchive-wasm',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'assets/libarchive.wasm',
        source: readFileSync(
          new URL('./node_modules/libarchive.js/dist/libarchive.wasm', import.meta.url),
        ),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), libarchiveWasm()],
});
