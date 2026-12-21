// Build check for the PWA precache (feature 11). Run after `vite build`:
//   node scripts/check-precache.mjs [distFolder]     (default: apps/web/dist)
// Reads the precache manifest inlined in `sw.js` by Workbox and fails (exit 1, every problem
// listed) when something the app needs offline is missing from it, or when a QuickJS file ships.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Keep in step with `workbox.globPatterns` in `apps/web/vite.config.ts`. */
const PRECACHED_EXTENSIONS = new Set([
  'js',
  'mjs',
  'css',
  'html',
  'webmanifest',
  'woff2',
  'wasm',
  'svg',
  'png',
  'ico',
  'pfb',
  'ttf',
]);

const defaultDist = fileURLToPath(new URL('../apps/web/dist', import.meta.url));
const distDir = resolve(process.argv[2] ?? defaultDist);

function extensionOf(file) {
  const name = basename(file);
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

function listFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

/** Index of the bracket closing the array that opens at `start`, skipping string literals. */
function findArrayEnd(source, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (quote !== null) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char;
    } else if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** `{url:"a.js",revision:null}` (minified) or `{"url": "a.js", ...}` (pretty) entries of the array. */
function readPrecacheUrls(swSource) {
  const call = swSource.indexOf('precacheAndRoute(');
  if (call === -1) {
    throw new Error(
      'sw.js has no precacheAndRoute(...) call (is this a Workbox generateSW build?).',
    );
  }
  const open = swSource.indexOf('[', call);
  const close = open === -1 ? -1 : findArrayEnd(swSource, open);
  if (close === -1) {
    throw new Error('Could not find the precache manifest array after precacheAndRoute(.');
  }
  const urls = [];
  const entryUrl = /["']?\burl["']?\s*:\s*("(?:[^"\\]|\\.)*")/g;
  for (const match of swSource.slice(open, close + 1).matchAll(entryUrl)) {
    urls.push(JSON.parse(match[1]));
  }
  if (urls.length === 0) throw new Error('The precache manifest in sw.js has no entries.');
  return urls;
}

function normalizeUrl(url) {
  return url.split(/[?#]/)[0].replace(/^(\.?\/)+/, '');
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function main() {
  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
    throw new Error(`Build folder not found: ${distDir}. Run "vite build" first.`);
  }
  const swPath = join(distDir, 'sw.js');
  if (!existsSync(swPath)) {
    throw new Error(`${swPath} not found: the PWA plugin did not generate a service worker.`);
  }

  const emitted = listFiles(distDir).map((full) => relative(distDir, full).split('\\').join('/'));
  const precachedList = readPrecacheUrls(readFileSync(swPath, 'utf8')).map(normalizeUrl);
  const precached = new Set(precachedList);
  const problems = [];

  // The same URL listed twice is noise at best and a revision conflict at worst.
  const seen = new Set();
  for (const url of precachedList) {
    if (seen.has(url)) problems.push(`${url} is precached more than once.`);
    seen.add(url);
  }

  const sizeOf = (file) => statSync(join(distDir, file)).size;
  const isRuntime = (file) => file === 'sw.js' || /^workbox-[^/]+\.js$/.test(file);

  // Everything the offline app needs.
  const libarchive = 'assets/libarchive.wasm';
  if (!emitted.includes(libarchive)) problems.push(`${libarchive} is missing from the build.`);
  else if (!precached.has(libarchive)) problems.push(`${libarchive} is not precached.`);

  const pdfWorkers = emitted.filter((file) => /^assets\/pdf\.worker[^/]*\.mjs$/.test(file));
  if (pdfWorkers.length === 0)
    problems.push('The PDF.js worker (assets/pdf.worker*.mjs) is missing.');
  for (const file of pdfWorkers) {
    if (!precached.has(file)) problems.push(`${file} (PDF.js worker) is not precached.`);
  }

  const groups = [
    { label: 'pdfjs/wasm/*.wasm', dir: 'assets/pdfjs/wasm/', ext: ['wasm'] },
    {
      label: 'pdfjs/standard_fonts/* (fonts)',
      dir: 'assets/pdfjs/standard_fonts/',
      ext: ['pfb', 'ttf'],
    },
    { label: 'woff2 fonts', dir: '', ext: ['woff2'] },
  ];
  const groupCounts = [];
  for (const group of groups) {
    const files = emitted.filter(
      (file) => file.startsWith(group.dir) && group.ext.includes(extensionOf(file)),
    );
    if (files.length === 0) problems.push(`No ${group.label} file in the build.`);
    const missing = files.filter((file) => !precached.has(file));
    for (const file of missing) problems.push(`${file} is not precached.`);
    groupCounts.push(`${group.label}: ${files.length - missing.length}/${files.length}`);
  }

  // Catch-all: files Workbox skipped silently (e.g. above maximumFileSizeToCacheInBytes).
  const alreadyReported = new Set(problems.map((problem) => problem.split(' ')[0]));
  for (const file of emitted) {
    if (isRuntime(file) || !PRECACHED_EXTENSIONS.has(extensionOf(file))) continue;
    if (!precached.has(file) && !alreadyReported.has(file)) {
      problems.push(
        `${file} (${formatBytes(sizeOf(file))}) matches the precache patterns but is not precached` +
          ' (over maximumFileSizeToCacheInBytes?).',
      );
    }
  }

  // Precached entries that are not in the build would make the service worker install fail.
  for (const url of precached) {
    if (!emitted.includes(url)) problems.push(`${url} is precached but not in the build folder.`);
  }

  // QuickJS (PDF scripting) must never ship: by name, and by content of every emitted file.
  for (const file of new Set([...emitted, ...precached])) {
    if (file.toLowerCase().includes('quickjs')) problems.push(`${file}: quickjs file name.`);
  }
  for (const file of emitted) {
    if (isRuntime(file)) continue;
    if (readFileSync(join(distDir, file)).toString('latin1').toLowerCase().includes('quickjs')) {
      problems.push(`${file}: content mentions quickjs.`);
    }
  }

  if (problems.length > 0) {
    console.error(
      `Precache check FAILED (${problems.length} problem${problems.length === 1 ? '' : 's'}):`,
    );
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }

  const sizes = [...precached].map((url) => ({ url, bytes: sizeOf(url) }));
  const total = sizes.reduce((sum, entry) => sum + entry.bytes, 0);
  const largest = sizes.reduce((best, entry) => (entry.bytes > best.bytes ? entry : best));
  console.log('Precache check passed');
  console.log(`  entries: ${precachedList.length} (all unique), total ${formatBytes(total)}`);
  console.log(`  ${libarchive}: precached`);
  console.log(`  PDF.js worker: ${pdfWorkers.join(', ')}`);
  console.log(`  ${groupCounts.join(' | ')}`);
  console.log(`  largest: ${largest.url} (${formatBytes(largest.bytes)})`);
  console.log('  no quickjs file or reference in the build');
}

try {
  main();
} catch (error) {
  console.error(`Precache check FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
