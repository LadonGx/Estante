/** Elements whose content is code, not something to read. */
const HIDDEN_ELEMENTS: ReadonlySet<string> = new Set(['script', 'style']);

/** Elements that start and end a line. */
const BLOCK_ELEMENTS: ReadonlySet<string> = new Set(['p', 'div', 'li']);

const BLOCK_END = Symbol('block-end');

/**
 * The text of a parsed tree, with `<br>` as a line break and block elements separated by lines.
 * Walks with its own stack: nesting chosen by the source must not overflow the call stack.
 */
function readText(root: Node): string {
  const parts: string[] = [];
  const pending: (Node | typeof BLOCK_END)[] = [root];
  let afterBreak = false;
  /** Nothing but spaces was written since the last line break. */
  let atLineStart = false;

  function pushBreak(): void {
    parts.push('\n');
    atLineStart = true;
  }

  // Neighbouring blocks share one line break; source newlines between them still count.
  function ensureLineBoundary(): void {
    if (parts.length === 0 || atLineStart) return;
    pushBreak();
  }

  for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
    if (item === BLOCK_END) {
      ensureLineBoundary();
      continue;
    }
    if (item.nodeType === Node.TEXT_NODE) {
      const raw = item.nodeValue ?? '';
      // The newline the source writes after its `<br>` would otherwise count twice.
      const text = afterBreak ? raw.replace(/^\n/, '') : raw;
      afterBreak = false;
      if (text !== '') {
        parts.push(text);
        const lastLine = text.slice(text.lastIndexOf('\n') + 1);
        atLineStart = lastLine.trim() === '' && (atLineStart || lastLine !== text);
      }
    } else if (item instanceof Element) {
      if (HIDDEN_ELEMENTS.has(item.localName)) continue;
      if (item.localName === 'br') {
        pushBreak();
        afterBreak = true;
        continue;
      }
      if (BLOCK_ELEMENTS.has(item.localName)) {
        ensureLineBoundary();
        pending.push(BLOCK_END);
      }
      for (let child = item.lastChild; child !== null; child = child.previousSibling) {
        pending.push(child);
      }
    }
  }
  return parts.join('');
}

/** One blank line at most, and none at either end. */
function collapseBlankLines(text: string): string {
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '' || (lines.length > 0 && lines[lines.length - 1] !== '')) lines.push(trimmed);
  }
  return lines.join('\n').trim();
}

/**
 * An HTML description from outside as plain text, or `null` when nothing is left. `DOMParser` builds
 * an inert document: it runs no script and loads nothing, and only its text leaves this function.
 */
export function descriptionToText(html: string | null): string | null {
  if (html === null) return null;
  // Inside `<body>` from the start, so that leading text is treated like the rest.
  const parsed = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  return collapseBlankLines(readText(parsed.documentElement)) || null;
}
