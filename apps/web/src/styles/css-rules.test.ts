import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourceRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const modules = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.module.css'))
  .map((path) => ({
    path: path.replaceAll('\\', '/'),
    css: readFileSync(join(sourceRoot, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
  }));

/** `color` itself, not `border-color`, `background-color` or `accent-color`. */
const FORBIDDEN: readonly [string, RegExp][] = [
  ['color: var(--warning)', /(?<![-\w])color\s*:[^;{}]*var\(\s*--warning\b/],
  ['color: var(--accent)', /(?<![-\w])color\s*:[^;{}]*var\(\s*--accent\s*[,)]/],
  ['--font-mono', /--font-mono/],
];

describe('CSS modules', () => {
  it('are all scanned', () => {
    expect(modules.length).toBeGreaterThan(40);
  });

  it.each(FORBIDDEN)('never bring back %s', (_name, pattern) => {
    expect(modules.filter(({ css }) => pattern.test(css)).map(({ path }) => path)).toEqual([]);
  });

  it.each(FORBIDDEN)('would catch %s', (name, pattern) => {
    expect(pattern.test(`.x { ${name}; }`)).toBe(true);
  });
});
