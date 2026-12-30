// Which spread a turn or a jump leads to, what must be known before showing it, and which pages to
// keep loaded. Pure: the pairs themselves come from `buildSpreads`.
import {
  anchorAfterOffsetChange,
  buildSpreads,
  spreadIndexOf,
  startAnchor,
  type Spread,
} from '@estante/shared';
import { isWidePage, type Size } from './page-size';

export type KnownPages = ReadonlyMap<number, Size | 'failed'>;

export interface SpreadRequest {
  /** Where the steps are counted from. */
  readonly base: 'shown' | 'open' | 'offset' | { readonly jump: number };
  /** Turns after `base`: negative goes back. Never more than there are in that direction. */
  readonly steps: number;
  /**
   * `base` was asked by a jump of the person: the saved page moves even with no turn over it. A
   * correction is only saved when the turns over it add up to something.
   */
  readonly report: boolean;
}

export interface Book {
  readonly total: number;
  readonly offset: boolean;
  /** The saved page. */
  readonly pageIndex: number;
  readonly anchor: number;
  readonly shown: Spread | null;
  readonly known: KnownPages;
}

export interface Resolved {
  readonly target: Spread;
  /** The anchor once `target` is on screen. */
  readonly anchor: number;
  /** Pages whose size still decides `target`. */
  readonly missing: readonly number[];
  /** `request.steps` cut to the spreads there are that way, as far as the known sizes say. */
  readonly steps: number;
}

type Waiting = Omit<Resolved, 'steps'>;

export function isWideKnown(known: KnownPages, page: number): boolean {
  const size = known.get(page);
  return size !== undefined && size !== 'failed' && isWidePage(size);
}

export function pagesOf(spread: Spread | null | undefined): number[] {
  if (!spread) return [];
  return spread.first === spread.last ? [spread.first] : [spread.first, spread.last];
}

export function hasPage(spread: Spread, page: number): boolean {
  return page >= spread.first && page <= spread.last;
}

/** `known` is replaced, never changed, when a size is learned: the pairs built for it stay good. */
const built = new WeakMap<KnownPages, Map<string, readonly Spread[]>>();

export function spreadsFor(anchor: number, total: number, known: KnownPages): readonly Spread[] {
  let byStart = built.get(known);
  if (byStart === undefined) {
    byStart = new Map();
    built.set(known, byStart);
  }
  const key = `${anchor}/${total}`;
  let spreads = byStart.get(key);
  if (spreads === undefined) {
    spreads = buildSpreads({ total, anchor, isWide: (page) => isWideKnown(known, page) });
    byStart.set(key, spreads);
  }
  return spreads;
}

/** The spread's own pages, and the neighbor that would change it by being wide. */
function missingFor(spread: Spread, anchor: number, { total, known }: Book): number[] {
  const forward = spread.first >= anchor;
  const edge = forward ? spread.first : spread.last;
  const neighbor = forward ? edge + 1 : edge - 1;
  const pages = pagesOf(spread);
  if (!isWideKnown(known, edge) && neighbor >= 0 && neighbor < total && !pages.includes(neighbor)) {
    pages.push(neighbor);
  }
  return pages.filter((page) => !known.has(page));
}

export function resolveRequest(request: SpreadRequest, book: Book): Resolved {
  const { total, offset, pageIndex, shown, known } = book;
  let anchor = book.anchor;
  const at = (page: number): Spread => {
    const spreads = spreadsFor(anchor, total, known);
    return spreads[spreadIndexOf(spreads, page)] ?? { first: page, last: page };
  };

  const waitingAt = (spread: Spread): Waiting | null => {
    const missing = missingFor(spread, anchor, book);
    return missing.length > 0 ? { target: spread, anchor, missing } : null;
  };
  /** The first spread on the way whose sizes are not all known: the one to wait for. */
  let waiting: Waiting | null = null;

  let target: Spread;
  const { base } = request;
  if (base === 'shown') {
    target = shown ?? at(pageIndex);
  } else {
    if (base === 'open') {
      anchor = pageIndex === 0 ? startAnchor(offset) : pageIndex;
      target = at(pageIndex);
    } else if (base === 'offset') {
      if (shown !== null) anchor = anchorAfterOffsetChange(shown, offset);
      target = at(pageIndex);
    } else if (base.jump === 0) {
      anchor = startAnchor(offset);
      target = at(0);
    } else {
      // The spread that has the page, then its first page becomes the anchor.
      target = at(base.jump);
      waiting = waitingAt(target);
      if (waiting === null) {
        anchor = target.first;
        target = at(anchor);
      }
    }
    waiting ??= waitingAt(target);
  }

  // The walk goes on past a spread it has to wait for, to count how many turns exist.
  const forward = request.steps > 0;
  let steps = 0;
  while (steps < Math.abs(request.steps)) {
    const page = forward ? target.last + 1 : target.first - 1;
    if (page < 0 || page >= total) break;
    const next = at(page);
    // Never a page twice nor one left out, whatever was learned since the spread on screen.
    target = forward
      ? { first: Math.max(next.first, page), last: next.last }
      : { first: next.first, last: Math.min(next.last, page) };
    steps += 1;
    waiting ??= waitingAt(target);
  }
  return { ...(waiting ?? { target, anchor, missing: [] }), steps: forward ? steps : 0 - steps };
}

/**
 * After a spread is on screen: a page between the anchor and it whose size was never seen could
 * still turn out wide and change its pairs. Then the anchor moves next to the spread.
 */
export function settledAnchor(anchor: number, spread: Spread, known: KnownPages): number {
  const forward = spread.first >= anchor;
  const from = forward ? anchor : spread.last + 1;
  const to = forward ? spread.first : anchor;
  for (let page = from; page < to; page += 1) {
    if (!known.has(page)) return forward ? spread.first : spread.last + 1;
  }
  return anchor;
}

/**
 * The pages to keep loaded, the most urgent first: what is on screen, the spread wanted, the next
 * two and the previous one.
 */
export function windowPages({
  spreads,
  shown,
  focus,
  missing,
}: {
  spreads: readonly Spread[];
  shown: Spread | null;
  focus: Spread;
  missing: readonly number[];
}): number[] {
  const index = spreadIndexOf(spreads, focus.first);
  return [
    ...new Set([
      ...pagesOf(shown),
      ...pagesOf(focus),
      ...missing,
      ...pagesOf(spreads[index + 1]),
      ...pagesOf(spreads[index + 2]),
      ...pagesOf(spreads[index - 1]),
    ]),
  ];
}
