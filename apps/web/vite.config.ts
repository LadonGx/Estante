import { readdirSync, readFileSync } from 'node:fs';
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

const PDFJS_ASSET_DIRS = ['cmaps', 'standard_fonts', 'wasm'] as const;
const PDFJS_ASSETS_PREFIX = 'assets/pdfjs/';

/** PDF scripting is never enabled, so the QuickJS engine files are never shipped or served. */
function isPdfjsAssetAllowed(fileName: string): boolean {
  return !fileName.toLowerCase().includes('quickjs');
}

/** `*_nowasm_fallback.js` is `import()`ed by PDF.js when WebAssembly fails, so it needs a JS type. */
function pdfjsAssetContentType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
  return 'application/octet-stream';
}

/** Throws when the folder cannot be read. */
function readPdfjsAssetDir(dir: string): string[] {
  return readdirSync(new URL(`./node_modules/pdfjs-dist/${dir}/`, import.meta.url), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && isPdfjsAssetAllowed(entry.name))
    .map((entry) => entry.name);
}

/** For the dev middleware: an unreadable folder just means "not served". */
function listPdfjsAssets(dir: string): string[] {
  try {
    return readPdfjsAssetDir(dir);
  } catch {
    return [];
  }
}

/**
 * PDF.js (feature 09) loads its engine assets from same-origin URLs: `cmaps/` (CJK and other
 * non-embedded CMaps), `standard_fonts/` (non-embedded base fonts) and `wasm/` (JPEG 2000, JBIG2
 * and colour-management decoders). Without them scanned PDFs and CJK text render blank. They are
 * emitted to `assets/pdfjs/<dir>/<file>` (the dev server serves the same URLs), without the
 * `quickjs*` files. Feature 11 must precache `wasm/` + `standard_fonts/` and runtime-cache `cmaps/`.
 */
function pdfjsAssets(): Plugin {
  let base = '/';
  return {
    name: 'estante:pdfjs-assets',
    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`;
    },
    generateBundle() {
      for (const dir of PDFJS_ASSET_DIRS) {
        const location = `node_modules/pdfjs-dist/${dir}/`;
        let names: string[];
        try {
          names = readPdfjsAssetDir(dir);
        } catch (error) {
          this.error(
            `Cannot read ${location} (${error instanceof Error ? error.message : String(error)}); ` +
              'the PDF reader would ship without its engine assets.',
          );
        }
        if (names.length === 0) {
          this.error(
            `${location} has no files to copy; the PDF reader needs them in assets/pdfjs/.`,
          );
        }
        for (const name of names) {
          this.emitFile({
            type: 'asset',
            fileName: `${PDFJS_ASSETS_PREFIX}${dir}/${name}`,
            source: readFileSync(
              new URL(`./node_modules/pdfjs-dist/${dir}/${name}`, import.meta.url),
            ),
          });
        }
      }
    },
    configureServer(server) {
      const urlPrefix = `${base}${PDFJS_ASSETS_PREFIX}`;
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0] ?? '';
        if (!pathname.startsWith(urlPrefix)) {
          next();
          return;
        }
        const [dir, name, ...rest] = pathname.slice(urlPrefix.length).split('/');
        let fileName: string;
        try {
          fileName = decodeURIComponent(name ?? '');
        } catch {
          // Malformed escape (`%E0%A4%A`): not one of ours.
          next();
          return;
        }
        if (
          rest.length > 0 ||
          dir === undefined ||
          !(PDFJS_ASSET_DIRS as readonly string[]).includes(dir) ||
          !listPdfjsAssets(dir).includes(fileName)
        ) {
          next();
          return;
        }
        res.setHeader('Content-Type', pdfjsAssetContentType(fileName));
        res.end(
          readFileSync(new URL(`./node_modules/pdfjs-dist/${dir}/${fileName}`, import.meta.url)),
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), libarchiveWasm(), pdfjsAssets()],
});
