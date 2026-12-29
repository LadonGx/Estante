/** Elements whose content is code, not something to read. */
const HIDDEN_ELEMENTS: ReadonlySet<string> = new Set(['script', 'style']);

/**
 * The text of a parsed tree, with `<br>` as a line break. Walks with its own stack: nesting chosen by
 * the source must not overflow the call stack.
 */
function readText(root: Node): string {
  const parts: string[] = [];
  const pending: Node[] = [root];
  let afterBreak = false;

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? '';
      // The newline the source writes after its `<br>` would otherwise count twice.
      parts.push(afterBreak ? text.replace(/^\n/, '') : text);
      afterBreak = false;
    } else if (node instanceof Element) {
      if (HIDDEN_ELEMENTS.has(node.localName)) continue;
      if (node.localName === 'br') {
        parts.push('\n');
        afterBreak = true;
        continue;
      }
      for (let child = node.lastChild; child !== null; child = child.previousSibling) {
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
