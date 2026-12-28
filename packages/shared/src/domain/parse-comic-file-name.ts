import { cleanFileName } from './file-label';
import { toSortTitle } from './sort-title';

export interface ParsedComicName {
  series: string | null;
  volume: number | null;
  chapter: number | null;
  title: string | null;
}

/** `(...)` contents that say nothing about the work, besides years. */
const REMOVABLE_TAGS: ReadonlySet<string> = new Set([
  // edition
  ...['digital', 'web', 'web-dl', 'scan', 'hq', 'hd', 'raw', 'fixed', 'v2', 'v3', 'color'],
  ...['colored', 'uncensored', 'complete', 'omnibus', 'tankobon', 'oficial', 'official'],
  // language
  ...['pt', 'pt-br', 'ptbr', 'br', 'en', 'eng', 'jp', 'jpn', 'es', 'esp', 'fr', 'de', 'it'],
  ...['kr', 'portugues', 'english', 'ingles', 'espanol', 'japanese'],
]);

/*
 * Every expression below is anchored and runs on one word, and the whole name is only walked
 * character by character: a very long name stays linear.
 */

/** Marker and number in one word. `C`, `V` and `#` only exist this way; `Ed.` needs its dot. */
const ATTACHED_MARKER =
  /^(vol\.?|volume\.?|v|cap\.?|capitulo\.?|chapter\.?|ch\.?|c|edicao\.?|ed\.|#)(\d+(?:\.\d+)?)([:,.\-–—]?)$/;
/** Markers that may be a word of their own, followed by the number. */
const MARKER_WORD = /^(vol\.?|volume\.?|cap\.?|capitulo\.?|chapter\.?|ch\.?|edicao\.?|ed\.)$/;
const MARKER_NUMBER = /^(\d+(?:\.\d+)?)([:,.\-–—]?)$/;
const BARE_NUMBER = /^\d+(?:\.\d+)?$/;
/** "005 v2" and "c005v2": the second version of a scan, not a volume. */
const VERSION_WORD = /^v[2-9]$/;
const VERSION_SUFFIX = /(\d)v[2-9]$/i;
/** A number written as a chapter: with a leading zero or a decimal part. */
const PADDED_NUMBER = /^(?:0\d+(?:\.\d+)?|\d+\.\d+)$/;

const TRAILING_SEPARATORS: ReadonlySet<string> = new Set([' ', '-', '–', '—', ':', ',', '|']);
const LEADING_SEPARATORS: ReadonlySet<string> = new Set([' ', '-', '–', '—', ':']);

/** A word, or a whole `(...)` group. */
interface Token {
  text: string;
  isGroup: boolean;
  spaceBefore: boolean;
}

interface Marker {
  kind: 'volume' | 'chapter';
  value: number;
  /** Token range of the marker, `end` excluded. */
  start: number;
  end: number;
  /** Nothing follows the number inside its word. */
  clean: boolean;
  /** Written with the single letter `c`, which is also how ordinary words end ("Plano C4"). */
  short: boolean;
  /** An upper case `C` without a leading zero: alone, it needs the batch or the library. */
  weak: boolean;
}

/** A number without a marker that may be the chapter. */
interface BareNumber {
  index: number;
  value: number;
  /** Leading zero or after ` - `: a chapter without asking the batch or the library. */
  sure: boolean;
  /** `toSortTitle` of the text before it. */
  key: string;
}

interface Analysis {
  tokens: Token[];
  volume: Marker | null;
  chapter: Marker | null;
  bare: BareNumber | null;
  /** `toSortTitle` of the text before the only marker, when that marker is weak. */
  weakKey: string | null;
}

function isComicFile(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return lower.endsWith('.cbz') || lower.endsWith('.cbr');
}

/** Index of each opening character that has its closing one, mapped to it. */
function matchPairs(text: string, open: string, close: string): Map<number, number> {
  const pairs = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === open) {
      stack.push(i);
    } else if (text[i] === close) {
      const start = stack.pop();
      if (start !== undefined) pairs.set(start, i);
    }
  }
  return pairs;
}

function removeBracketGroups(text: string): string {
  const pairs = matchPairs(text, '[', ']');
  let result = '';
  for (let i = 0; i < text.length; i += 1) {
    const end = pairs.get(i);
    if (end === undefined) {
      result += text.charAt(i);
    } else {
      result += ' ';
      i = end;
    }
  }
  return result.replace(/\s+/g, ' ').trim();
}

/**
 * "Neblina.Vol.03.Cap.12": in a name without spaces the dots are the spaces. They stay in decimals
 * ("010.5"), in initials ("S.O.S") and in `Ed.`, which needs its own.
 */
function spaceDots(text: string): string {
  const groups = matchPairs(text, '(', ')');
  const dots: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const groupEnd = groups.get(i);
    if (groupEnd !== undefined) i = groupEnd;
    else if (text[i] === ' ') return text;
    else if (text[i] === '.') dots.push(i);
  }

  let result = '';
  let start = 0;
  dots.forEach((dot, index) => {
    const before = text.slice(start, dot);
    const after = text.slice(dot + 1, dots[index + 1] ?? text.length);
    const isDecimal =
      /\d$/.test(before) && !/^\d{4}$/.test(before) && /^\d(?:v[2-9])?$/i.test(after);
    const isInitial = /^\p{L}$/u.test(before) && /^\p{L}$/u.test(after);
    const keep = isDecimal || isInitial || before.toLowerCase() === 'ed';
    result += before + (keep ? '.' : ' ');
    start = dot + 1;
  });
  return (result + text.slice(start)).replace(/\s+/g, ' ').trim();
}

function tokenize(text: string): Token[] {
  const groups = matchPairs(text, '(', ')');
  const tokens: Token[] = [];
  const push = (start: number, end: number, isGroup: boolean): void => {
    const spaceBefore = start === 0 || text[start - 1] === ' ';
    tokens.push({ text: text.slice(start, end), isGroup, spaceBefore });
  };

  let wordStart = -1;
  for (let i = 0; i <= text.length; i += 1) {
    const groupEnd = groups.get(i);
    if (i === text.length || text[i] === ' ' || groupEnd !== undefined) {
      if (wordStart >= 0) push(wordStart, i, false);
      wordStart = -1;
      if (groupEnd !== undefined) {
        push(i, groupEnd + 1, true);
        i = groupEnd;
      }
    } else if (wordStart < 0) {
      wordStart = i;
    }
  }
  return tokens;
}

function dropTokens(
  tokens: readonly Token[],
  drop: (token: Token, index: number) => boolean,
): Token[] {
  const kept: Token[] = [];
  let dropped = false;
  tokens.forEach((token, index) => {
    if (drop(token, index)) {
      dropped = true;
      return;
    }
    // What stood around a removed group must not run together.
    kept.push(dropped ? { ...token, spaceBefore: true } : token);
    dropped = false;
  });
  return kept;
}

function join(tokens: readonly Token[]): string {
  return tokens
    .map((token, index) => (index > 0 && token.spaceBefore ? ` ${token.text}` : token.text))
    .join('');
}

// Loops, because an expression such as `[-\s]+$` is quadratic.
function trimEndSeparators(text: string): string {
  let end = text.length;
  while (end > 0 && TRAILING_SEPARATORS.has(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

function trimStartSeparators(text: string): string {
  let start = 0;
  while (start < text.length && LEADING_SEPARATORS.has(text.charAt(start))) start += 1;
  return text.slice(start);
}

function isYear(value: number): boolean {
  return value >= 1900 && value < 2100;
}

function isTagGroup(token: Token): boolean {
  if (!token.isGroup) return false;
  return token.text
    .slice(1, -1)
    .split(',')
    .map(toSortTitle)
    .every(
      (part) =>
        part === '' || REMOVABLE_TAGS.has(part) || (/^\d{4}$/.test(part) && isYear(Number(part))),
    );
}

/** `null` for a run of digits too long to be a number of anything. */
function toNumber(digits: string): number | null {
  const value = Number(digits);
  return value <= Number.MAX_SAFE_INTEGER ? value : null;
}

/** The marker that starts at `index`, if there is one. */
function markerAt(tokens: readonly Token[], index: number): Marker | null {
  const token = tokens[index];
  if (token === undefined || token.isGroup || !token.spaceBefore) return null;
  const word = toSortTitle(token.text);

  let name: string | undefined;
  let digits: string | undefined;
  let tail: string | undefined;
  let end = index + 1;
  const attached = ATTACHED_MARKER.exec(word);
  if (attached) {
    [, name, digits, tail] = attached;
  } else {
    const next = tokens[index + 1];
    const number = next && !next.isGroup ? MARKER_NUMBER.exec(next.text) : null;
    if (!MARKER_WORD.test(word) || !number) return null;
    name = word;
    [, digits, tail] = number;
    end = index + 2;
  }

  const value = toNumber(digits ?? '');
  if (value === null) return null;
  const kind = name?.startsWith('v') ? 'volume' : 'chapter';
  const short = name === 'c';
  const weak = short && token.text.startsWith('C') && !/^0\d/.test(digits ?? '');
  return { kind, value, start: index, end, clean: tail === '', short, weak };
}

/** Drops the version of a scan after a chapter: "005 v2", "005v2", "c005 v2", "Cap 05 v2". */
function dropVersions(tokens: readonly Token[]): Token[] {
  const cut = tokens.map((token) => {
    if (token.isGroup || !VERSION_SUFFIX.test(token.text)) return token;
    const text = token.text.replace(VERSION_SUFFIX, '$1');
    const isNumber = PADDED_NUMBER.test(text) || ATTACHED_MARKER.test(toSortTitle(text));
    return isNumber ? { ...token, text } : token;
  });

  const chapterEnds = new Set<number>();
  for (let i = 0; i < cut.length; i += 1) {
    const marker = markerAt(cut, i);
    if (marker?.kind === 'chapter') chapterEnds.add(marker.end);
    else if (PADDED_NUMBER.test(cut[i]?.text ?? '')) chapterEnds.add(i + 1);
    if (marker) i = marker.end - 1;
  }
  return dropTokens(
    cut,
    (token, index) =>
      !token.isGroup && chapterEnds.has(index) && VERSION_WORD.test(token.text.toLowerCase()),
  );
}

/**
 * The first volume and the first chapter; a repeated marker is ordinary title text. So is one that
 * comes after words, when it reads like the end of a title: `C4`, or a volume after the chapter.
 */
function findMarkers(tokens: readonly Token[]): {
  volume: Marker | null;
  chapter: Marker | null;
} {
  let volume: Marker | null = null;
  let chapter: Marker | null = null;
  /** Ordinary words since the first marker, not only separators and groups. */
  let words = false;
  for (let i = 0; i < tokens.length && (volume === null || chapter === null); i += 1) {
    const token = tokens[i];
    const marker = markerAt(tokens, i);
    if (marker !== null) {
      i = marker.end - 1;
      const isRepeated = (marker.kind === 'volume' ? volume : chapter) !== null;
      const readsAsTitle = words && (marker.kind === 'volume' || marker.short);
      if (!isRepeated && !readsAsTitle) {
        if (marker.kind === 'volume') volume = marker;
        else chapter = marker;
        continue;
      }
    } else if (token === undefined || token.isGroup || trimStartSeparators(token.text) === '') {
      continue;
    }
    words = volume !== null || chapter !== null;
  }
  return { volume, chapter };
}

/**
 * The number at the end of the name, not counting `(...)` groups after it. After a volume marker it
 * only counts when it comes right after the volume and is `sure`.
 */
function findBareNumber(tokens: readonly Token[], volume: Marker | null): BareNumber | null {
  let index = tokens.length - 1;
  while (tokens[index]?.isGroup) index -= 1;
  const token = tokens[index];
  if (token === undefined || !token.spaceBefore || !BARE_NUMBER.test(token.text)) return null;

  const value = toNumber(token.text);
  if (value === null || isYear(value)) return null;

  const previous = tokens[index - 1];
  const afterDash = previous?.text === '-' && previous.spaceBefore;
  const sure = /^0\d/.test(token.text) || afterDash;

  if (volume !== null) {
    const adjacent = index === volume.end || (index === volume.end + 1 && afterDash);
    if (!volume.clean || !adjacent || !sure) return null;
  }

  const key = toSortTitle(trimEndSeparators(join(tokens.slice(0, index))));
  return { index, value, sure, key };
}

/** Rules 1 to 3, and the candidate of rule 4. */
function analyze(fileName: string): Analysis {
  const text = spaceDots(removeBracketGroups(cleanFileName(fileName)));
  let tokens = dropVersions(dropTokens(tokenize(text), isTagGroup));

  let markers = findMarkers(tokens);
  const starts = [markers.volume, markers.chapter].flatMap((m) => (m ? [m.start] : []));
  if (starts.length > 0) {
    // Any other group after a marker goes too.
    const first = Math.min(...starts);
    tokens = dropTokens(tokens, (token, index) => token.isGroup && index > first);
    markers = findMarkers(tokens);
  }

  const bare = markers.chapter === null ? findBareNumber(tokens, markers.volume) : null;
  const { volume, chapter } = markers;
  const weakKey =
    volume === null && chapter?.weak
      ? toSortTitle(trimEndSeparators(join(tokens.slice(0, chapter.start))))
      : null;
  return { tokens, ...markers, bare, weakKey };
}

function toParsedName(analysis: Analysis, bare: BareNumber | null): ParsedComicName {
  const { tokens, volume, chapter } = analysis;
  const marks = [volume, chapter, bare && { start: bare.index, end: bare.index + 1 }].filter(
    (mark) => mark !== null,
  );

  if (marks.length === 0) {
    return { series: null, volume: null, chapter: null, title: join(tokens) || null };
  }

  const first = Math.min(...marks.map((mark) => mark.start));
  const last = Math.max(...marks.map((mark) => mark.end));
  return {
    series: trimEndSeparators(join(tokens.slice(0, first))) || null,
    volume: volume?.value ?? null,
    chapter: chapter?.value ?? bare?.value ?? null,
    // Nothing but groups follows an accepted number, and rule 2 removes those.
    title: bare ? null : trimStartSeparators(join(tokens.slice(last))) || null,
  };
}

/**
 * The file name cleaned of extension, `_`, `[...]` groups and tags: the title of a work without a
 * series and the name of an item still waiting in the queue. Names that are not `.cbz` or `.cbr`
 * keep the plain `cleanFileName` rule.
 */
export function cleanComicTitle(fileName: string): string {
  const raw = fileName.trim();
  const dot = raw.lastIndexOf('.');
  // "___.cbz" has nothing left once cleaned: better the raw name, but never with the extension.
  const fallback = cleanFileName(fileName) || (dot > 0 ? raw.slice(0, dot) : raw);
  if (!isComicFile(fileName)) return fallback;

  const { tokens, bare } = analyze(fileName);
  const kept = bare?.sure
    ? dropTokens(tokens, (token, index) => token.isGroup && index > bare.index)
    : tokens;
  return join(kept) || fallback;
}

/**
 * Reads series, volume, chapter and title from comic file names (spec 15). One result per name, in
 * the same order; the names are one import batch, which can vouch for a number without a marker.
 * A name that cannot be understood safely keeps `series: null`: the series is never guessed.
 */
export function parseComicFileNames(
  fileNames: readonly string[],
  existingSeriesKeys: ReadonlySet<string>,
): ParsedComicName[] {
  const analyses = fileNames.map((name) => (isComicFile(name) ? analyze(name) : null));

  // Different numbers per remaining text: the same number twice says nothing about a series.
  const batch = new Map<string, Set<number>>();
  const count = (key: string, value: number): void => {
    batch.set(key, (batch.get(key) ?? new Set<number>()).add(value));
  };
  for (const analysis of analyses) {
    if (analysis === null || analysis.volume !== null) continue;
    if (analysis.bare !== null) count(analysis.bare.key, analysis.bare.value);
    if (analysis.weakKey !== null && analysis.chapter) {
      count(analysis.weakKey, analysis.chapter.value);
    }
  }
  const vouched = (key: string): boolean =>
    (batch.get(key)?.size ?? 0) >= 2 || existingSeriesKeys.has(key);

  return analyses.map((analysis) => {
    if (analysis === null) return { series: null, volume: null, chapter: null, title: null };

    const { bare, volume, weakKey } = analysis;
    if (weakKey !== null && !vouched(weakKey)) {
      return toParsedName({ ...analysis, chapter: null }, null);
    }
    const accepted = bare !== null && (bare.sure || (volume === null && vouched(bare.key)));
    return toParsedName(analysis, accepted ? bare : null);
  });
}
