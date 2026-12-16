const DIGIT_ZERO = 48; // '0'
const DIGIT_NINE = 57; // '9'

function isAsciiDigit(code: number): boolean {
  return code >= DIGIT_ZERO && code <= DIGIT_NINE;
}

function compareDigitRuns(
  a: string,
  aStart: number,
  aEnd: number,
  b: string,
  bStart: number,
  bEnd: number,
): number {
  let i = aStart;
  while (i < aEnd && a.charCodeAt(i) === DIGIT_ZERO) {
    i += 1;
  }

  let j = bStart;
  while (j < bEnd && b.charCodeAt(j) === DIGIT_ZERO) {
    j += 1;
  }

  const lenA = aEnd - i;
  const lenB = bEnd - j;
  if (lenA !== lenB) {
    return lenA < lenB ? -1 : 1;
  }

  while (i < aEnd && j < bEnd) {
    const codeA = a.charCodeAt(i);
    const codeB = b.charCodeAt(j);
    if (codeA !== codeB) {
      return codeA < codeB ? -1 : 1;
    }
    i += 1;
    j += 1;
  }

  return 0;
}

/**
 * Case-insensitive natural string comparator.
 * Compares contiguous ASCII digit runs by numeric value, with a deterministic
 * raw-string tiebreak when case-insensitive and numeric forms are equivalent.
 */
export function naturalCompare(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  const aLower = a.toLowerCase();
  const bLower = b.toLowerCase();
  let ia = 0;
  let ib = 0;

  while (ia < aLower.length && ib < bLower.length) {
    const codeA = aLower.charCodeAt(ia);
    const codeB = bLower.charCodeAt(ib);

    if (isAsciiDigit(codeA) && isAsciiDigit(codeB)) {
      let endA = ia + 1;
      while (endA < aLower.length && isAsciiDigit(aLower.charCodeAt(endA))) {
        endA += 1;
      }

      let endB = ib + 1;
      while (endB < bLower.length && isAsciiDigit(bLower.charCodeAt(endB))) {
        endB += 1;
      }

      const numCmp = compareDigitRuns(aLower, ia, endA, bLower, ib, endB);
      if (numCmp !== 0) {
        return numCmp;
      }

      ia = endA;
      ib = endB;
      continue;
    }

    if (codeA !== codeB) {
      return codeA < codeB ? -1 : 1;
    }

    ia += 1;
    ib += 1;
  }

  if (ia !== aLower.length || ib !== bLower.length) {
    return ia === aLower.length ? -1 : 1;
  }

  return a < b ? -1 : a > b ? 1 : 0;
}
