import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { OutlineItem } from './types';

/** The part of `PDFDocumentProxy` the outline needs. */
type OutlinePdf = Pick<PDFDocumentProxy, 'getDestination' | 'getPageIndex' | 'numPages'>;

/** Where an outline entry leads, once resolved on click. */
export type OutlineTarget = { type: 'page'; pageNumber: number } | { type: 'url'; href: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeDest(raw: unknown): OutlineItem['dest'] {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw as readonly unknown[];
  return null;
}

/**
 * Narrows the `unknown` result of `pdf.getOutline()` into `OutlineItem[]`: `null` or any
 * non-array → `[]`, non-object entries are skipped, titles are trimmed, `dest` is a string, an
 * array or `null`, and `url` comes from `url` only (never `unsafeUrl`). `items` is normalized
 * recursively.
 */
export function normalizeOutline(raw: unknown): OutlineItem[] {
  if (!Array.isArray(raw)) return [];
  const items: OutlineItem[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (record === null) continue;
    const rawTitle = record['title'];
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    const rawUrl = record['url'];
    const url = typeof rawUrl === 'string' ? rawUrl : null;
    items.push({
      title,
      dest: normalizeDest(record['dest']),
      url,
      items: normalizeOutline(record['items']),
    });
  }
  return items;
}

/** True only for absolute `http:` / `https:` URLs (scheme compared case-insensitively). */
export function isHttpUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol.toLowerCase();
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** An entry is clickable when it has a destination or an http(s) URL. */
export function isOutlineItemEnabled(item: OutlineItem): boolean {
  if (typeof item.dest === 'string' && item.dest.length > 0) return true;
  if (Array.isArray(item.dest) && item.dest.length > 0) return true;
  return item.url !== null && isHttpUrl(item.url);
}

function isRefProxy(value: unknown): value is { num: number; gen: number } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record['num'] === 'number' &&
    Number.isInteger(record['num']) &&
    typeof record['gen'] === 'number' &&
    Number.isInteger(record['gen'])
  );
}

/** 1-based page number of an explicit destination, or `null` when it cannot be resolved. */
async function destinationPageNumber(
  pdf: OutlinePdf,
  destination: readonly unknown[],
): Promise<number | null> {
  const first = destination[0];
  let pageIndex: number;
  if (isRefProxy(first)) {
    pageIndex = await pdf.getPageIndex({ num: first.num, gen: first.gen });
  } else if (typeof first === 'number' && Number.isInteger(first)) {
    pageIndex = first;
  } else {
    return null;
  }
  if (!Number.isInteger(pageIndex)) return null;
  const pageNumber = pageIndex + 1;
  if (pageNumber < 1 || pageNumber > pdf.numPages) return null;
  return pageNumber;
}

/**
 * Resolves an outline entry to a page or an external URL **on click** (named destinations are
 * looked up only now). A named destination is resolved with `getDestination`; the destination's
 * first element is either a page reference (`getPageIndex`) or a 0-based page index. An entry
 * without a destination but with an `http:` / `https:` URL becomes a URL target. Anything else,
 * an out-of-range page or any thrown error → `null`.
 */
export async function resolveOutlineTarget(
  pdf: OutlinePdf,
  item: OutlineItem,
): Promise<OutlineTarget | null> {
  try {
    const { dest } = item;
    const hasDest =
      (typeof dest === 'string' && dest.length > 0) || (Array.isArray(dest) && dest.length > 0);
    if (hasDest) {
      const destination: unknown = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      if (!Array.isArray(destination)) return null;
      const pageNumber = await destinationPageNumber(pdf, destination);
      return pageNumber === null ? null : { type: 'page', pageNumber };
    }
    if (item.url !== null && isHttpUrl(item.url)) {
      return { type: 'url', href: item.url };
    }
    return null;
  } catch {
    return null;
  }
}
