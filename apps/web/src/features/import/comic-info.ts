import { naturalCompare } from '@estante/shared';
import { XMLParser } from 'fast-xml-parser';

import type { ComicInfo } from './messages';

const PAGE_EXTENSIONS: ReadonlySet<string> = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif']);

/**
 * Whether a zip entry name is a comic page: an image extension (case-insensitive), outside
 * `__MACOSX` and not a dotfile (any path segment starting with `.`). Pure; reused by the reader.
 */
export function isPageEntry(name: string): boolean {
  const segments = name.split(/[\\/]/);
  const fileName = segments[segments.length - 1] ?? '';
  if (fileName === '') return false;
  if (segments.some((segment) => segment === '__MACOSX' || segment.startsWith('.'))) return false;
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return false;
  return PAGE_EXTENSIONS.has(fileName.slice(dot + 1).toLowerCase());
}

/** Natural order (`page2` before `page10`); returns a new array. */
export function sortPageNames(names: readonly string[]): string[] {
  return [...names].sort(naturalCompare);
}

const parser = new XMLParser({
  // Keep every value a string: "007" and "1984" must not become numbers on their own.
  parseTagValue: false,
  parseAttributeValue: false,
  ignoreAttributes: true,
  trimValues: true,
});

function textOf(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return textOf(value[0]);
  if (typeof value === 'object' && value !== null && '#text' in value) {
    return textOf((value as { '#text': unknown })['#text']);
  }
  return null;
}

function numberOf(value: unknown): number | null {
  const text = textOf(value);
  if (text === null) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** ComicInfo's schema default for unknown numbers is -1; `isValid` rejects it (and worse). */
function numberOrUnset(value: unknown, isValid: (parsed: number) => boolean): number | null {
  const parsed = numberOf(value);
  return parsed !== null && isValid(parsed) ? parsed : null;
}

function listOf(value: unknown): string[] {
  const text = textOf(value);
  if (text === null) return [];
  return text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

function kindOf(value: unknown): ComicInfo['kind'] {
  const text = textOf(value)?.toLowerCase();
  if (text === 'yes' || text === 'yesandrighttoleft') return 'manga';
  if (text === 'no') return 'comic';
  return null;
}

/** Lower-cases the tag names so `<series>` and `<Series>` read the same. */
function lowerCaseKeys(record: Record<string, unknown>): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    const lower = key.toLowerCase();
    if (!map.has(lower)) map.set(lower, value);
  }
  return map;
}

/**
 * Parses `ComicInfo.xml`. Tolerant: unknown tags are ignored, values are trimmed, empty ones
 * become `null`, `Writer`/`Genre` are split on commas. Throws only when the XML is not parseable.
 */
export function parseComicInfo(xml: string): ComicInfo {
  const parsed: unknown = parser.parse(xml);
  const root =
    typeof parsed === 'object' && parsed !== null
      ? lowerCaseKeys(parsed as Record<string, unknown>)
      : new Map<string, unknown>();
  const rootValue = root.get('comicinfo');
  const fields =
    typeof rootValue === 'object' && rootValue !== null && !Array.isArray(rootValue)
      ? lowerCaseKeys(rootValue as Record<string, unknown>)
      : new Map<string, unknown>();

  return {
    series: textOf(fields.get('series')),
    // `Number` may be any value the source uses (0, negative, 1.5); only the -1 default is unset.
    number: numberOrUnset(fields.get('number'), (parsed) => parsed !== -1),
    volume: numberOrUnset(fields.get('volume'), (parsed) => parsed >= 0),
    title: textOf(fields.get('title')),
    writers: listOf(fields.get('writer')),
    summary: textOf(fields.get('summary')),
    genres: listOf(fields.get('genre')),
    year: numberOrUnset(fields.get('year'), (parsed) => parsed > 0),
    kind: kindOf(fields.get('manga')),
  };
}
