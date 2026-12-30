/** The pages on screen together in double page. `first === last`: one page. */
export interface Spread {
  readonly first: number;
  readonly last: number;
}

function clampAnchor(anchor: number, total: number): number {
  if (Number.isNaN(anchor)) return 0;
  return Math.max(0, Math.min(total, Math.trunc(anchor)));
}

/**
 * Every spread of a file, in reading order, each page exactly once. Pairs are made forwards from
 * the anchor and backwards from the page before it, so turning pages never changes them.
 *
 * `isWide` must answer `false` while the size of a page is unknown or the page failed.
 */
export function buildSpreads({
  total,
  anchor,
  isWide,
}: {
  total: number;
  anchor: number;
  isWide: (page: number) => boolean;
}): Spread[] {
  if (!(total > 0)) return [];
  const start = clampAnchor(anchor, total);

  const before: Spread[] = [];
  for (let page = start - 1; page >= 0; page -= 1) {
    if (page === 0 || isWide(page) || isWide(page - 1)) {
      before.push({ first: page, last: page });
    } else {
      before.push({ first: page - 1, last: page });
      page -= 1;
    }
  }
  const spreads = before.reverse();

  for (let page = start; page < total; page += 1) {
    if (page === total - 1 || isWide(page) || isWide(page + 1)) {
      spreads.push({ first: page, last: page });
    } else {
      spreads.push({ first: page, last: page + 1 });
      page += 1;
    }
  }

  return spreads;
}

/** Index of the spread that has `page`, or -1. `spreads` are in reading order, as built. */
export function spreadIndexOf(spreads: readonly Spread[], page: number): number {
  let low = 0;
  let high = spreads.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const spread = spreads[middle]!;
    if (page < spread.first) high = middle - 1;
    else if (page > spread.last) low = middle + 1;
    else return middle;
  }
  return -1;
}

/** The anchor of a file without a saved page, and of Home: with offset, page 0 stands alone. */
export function startAnchor(offset: boolean): number {
  return offset ? 1 : 0;
}

/** The anchor after the offset option changed to `offset` with `shown` on screen. */
export function anchorAfterOffsetChange(shown: Spread, offset: boolean): number {
  return shown.first === shown.last ? startAnchor(offset) : shown.last;
}
