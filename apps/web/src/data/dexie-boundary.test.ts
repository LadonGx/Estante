import { describe, expect, it } from 'vitest';

// Every source file of the web app, as raw text (resolved at build time by Vite).
const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const DEXIE_IMPORT = /from\s+['"]dexie/;
const DB_IMPORT = /from\s+['"](?:\.{1,2}\/)+(?:data\/)?db['"]/;

function isRepoOrDb(path: string): boolean {
  return path.startsWith('/src/data/repos/') || path === '/src/data/db.ts';
}

function isTest(path: string): boolean {
  return /\.test\.tsx?$/.test(path);
}

function offenders(matches: (path: string, text: string) => boolean): string[] {
  return Object.entries(sources)
    .filter(([path, text]) => matches(path, text))
    .map(([path]) => path);
}

describe('data layer boundary', () => {
  it('finds the source files', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(Object.keys(sources)).toContain('/src/data/db.ts');
  });

  it('keeps dexie and dexie-react-hooks imports inside data/repos and data/db.ts', () => {
    expect(offenders((path, text) => !isRepoOrDb(path) && DEXIE_IMPORT.test(text))).toEqual([]);
  });

  it('imports db.ts only from the repositories (tests may reset it)', () => {
    expect(
      offenders((path, text) => !isRepoOrDb(path) && !isTest(path) && DB_IMPORT.test(text)),
    ).toEqual([]);
  });
});
