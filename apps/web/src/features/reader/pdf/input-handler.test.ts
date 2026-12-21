import { afterEach, describe, expect, it } from 'vitest';
import { hasTextSelection, isInteractiveTarget, mapPdfKey } from './input-handler';
import type { PdfAction } from './types';

type KeyEvent = Parameters<typeof mapPdfKey>[0];

function key(
  value: string,
  overrides: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>> = {},
): KeyEvent {
  return { key: value, ctrlKey: false, metaKey: false, altKey: false, target: null, ...overrides };
}

const created: HTMLElement[] = [];

function track<T extends HTMLElement>(element: T): T {
  document.body.append(element);
  created.push(element);
  return element;
}

function elementFromHtml(html: string): HTMLElement {
  const host = track(document.createElement('div'));
  host.innerHTML = html;
  const element = host.firstElementChild;
  if (element === null) throw new Error(`No element in ${html}`);
  return element as HTMLElement;
}

function inside(html: string, selector: string): Element {
  const root = elementFromHtml(html);
  const found = selector === '' ? root : root.querySelector(selector);
  if (found === null) throw new Error(`Missing ${selector} in ${html}`);
  return found;
}

afterEach(() => {
  for (const element of created.splice(0)) element.remove();
});

const MAPPINGS: ReadonlyArray<[string, PdfAction]> = [
  ['PageUp', 'previousPage'],
  ['PageDown', 'nextPage'],
  ['Home', 'firstPage'],
  ['End', 'lastPage'],
  ['+', 'zoomIn'],
  ['=', 'zoomIn'],
  ['-', 'zoomOut'],
  ['−', 'zoomOut'],
  ['0', 'zoomReset'],
  ['x', 'toggleHud'],
  ['X', 'toggleHud'],
  ['t', 'outline'],
  ['T', 'outline'],
  ['c', 'files'],
  ['C', 'files'],
  ['f', 'fullscreen'],
  ['F', 'fullscreen'],
  ['?', 'shortcuts'],
  ['Escape', 'escape'],
];

describe('mapPdfKey', () => {
  it.each(MAPPINGS)('maps %j to %s', (value, action) => {
    expect(mapPdfKey(key(value))).toBe(action);
  });

  it('uses the minus sign U+2212 for zoom out (as well as the plain hyphen)', () => {
    expect('−'.codePointAt(0)).toBe(0x2212);
    expect(mapPdfKey(key('\u2212'))).toBe('zoomOut');
  });

  it.each([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    ' ',
    'Space',
    'Enter',
    'Tab',
    'a',
    'A',
    '1',
    'h',
    'p',
    's',
    'z',
    'Delete',
    'Backspace',
    'F1',
  ])('leaves %j to the browser (native scroll or unused key)', (value) => {
    expect(mapPdfKey(key(value))).toBeNull();
  });

  it('ignores combinations with Ctrl, Meta or Alt, including Escape', () => {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      for (const value of ['PageDown', 'x', 'T', '+', '0', '?', 'Escape', 'Home']) {
        expect(mapPdfKey(key(value, { [modifier]: true }))).toBeNull();
      }
    }
  });

  it('keeps Shift out of the modifiers (the "?" and "+" keys need it)', () => {
    expect(mapPdfKey({ ...key('?'), shiftKey: true } as KeyEvent)).toBe('shortcuts');
    expect(mapPdfKey({ ...key('+'), shiftKey: true } as KeyEvent)).toBe('zoomIn');
  });

  it.each([
    ['text input', '<input type="text">'],
    ['input without a type', '<input>'],
    ['number input', '<input type="number">'],
    ['search input', '<input type="search">'],
    ['email input', '<input type="email">'],
    ['password input', '<input type="password">'],
    ['uppercase TEXT input', '<input type="TEXT">'],
    ['textarea', '<textarea></textarea>'],
    ['select', '<select><option>1</option></select>'],
    ['contenteditable="true"', '<div contenteditable="true">texto</div>'],
    ['contenteditable (empty attribute)', '<div contenteditable>texto</div>'],
    ['contenteditable="plaintext-only"', '<div contenteditable="plaintext-only">texto</div>'],
  ])('ignores every key while a %s has focus', (_name, html) => {
    const target = elementFromHtml(html);
    for (const [value] of MAPPINGS) {
      expect(mapPdfKey(key(value, { target }))).toBeNull();
    }
    // Includes Escape and Enter: the page input handles those itself.
    expect(mapPdfKey(key('Escape', { target }))).toBeNull();
    expect(mapPdfKey(key('Enter', { target }))).toBeNull();
  });

  it('ignores keys targeted at a child of a contenteditable region', () => {
    const child = inside('<div contenteditable="true"><span id="t">texto</span></div>', '#t');
    expect(mapPdfKey(key('x', { target: child }))).toBeNull();
    expect(mapPdfKey(key('PageDown', { target: child }))).toBeNull();
    expect(mapPdfKey(key('Escape', { target: child }))).toBeNull();
  });

  it('keeps handling keys when a checkbox, radio, range, button or submit input has focus', () => {
    for (const type of ['checkbox', 'radio', 'range', 'button', 'submit']) {
      const target = elementFromHtml(`<input type="${type}">`);
      expect(mapPdfKey(key('x', { target }))).toBe('toggleHud');
      expect(mapPdfKey(key('PageDown', { target }))).toBe('nextPage');
      expect(mapPdfKey(key('Escape', { target }))).toBe('escape');
    }
  });

  it('handles keys when a button, a plain element or a non-element target receives them', () => {
    const button = elementFromHtml('<button>Ok</button>');
    const plain = elementFromHtml('<div>área de leitura</div>');
    expect(mapPdfKey(key('x', { target: button }))).toBe('toggleHud');
    expect(mapPdfKey(key('t', { target: plain }))).toBe('outline');
    expect(mapPdfKey(key('t', { target: document.body }))).toBe('outline');
    expect(mapPdfKey(key('t', { target: null }))).toBe('outline');
    expect(mapPdfKey(key('t', { target: window }))).toBe('outline');
  });

  it('treats a contenteditable="false" element as a normal element', () => {
    const target = elementFromHtml('<div contenteditable="false">texto</div>');
    expect(mapPdfKey(key('x', { target }))).toBe('toggleHud');
  });
});

const INTERACTIVE_CASES: ReadonlyArray<[string, string, string]> = [
  ['a button', '<button>Ok</button>', ''],
  ['a span inside a button', '<button><span id="t">dentro</span></button>', '#t'],
  [
    'a nested SVG inside a button',
    '<button><span><svg><path id="t"></path></svg></span></button>',
    '#t',
  ],
  ['a link with href', '<a href="/obra/1">Obra</a>', ''],
  ['a span inside a link', '<a href="/obra/1"><span id="t">Obra</span></a>', '#t'],
  ['an input', '<input type="text">', ''],
  ['a checkbox', '<input type="checkbox">', ''],
  ['a select', '<select><option>a</option></select>', ''],
  ['a textarea', '<textarea></textarea>', ''],
  ['a contenteditable element', '<div contenteditable="true">texto</div>', ''],
  [
    'a child of a contenteditable element',
    '<div contenteditable="true"><span id="t">x</span></div>',
    '#t',
  ],
  ['a label', '<label>Nome</label>', ''],
  ['a span inside a label', '<label><span id="t">Nome</span></label>', '#t'],
  ['a summary', '<details><summary>Mais</summary></details>', 'summary'],
];

describe('isInteractiveTarget', () => {
  it.each(INTERACTIVE_CASES)('treats %s as interactive', (_name, html, selector) => {
    expect(isInteractiveTarget(inside(html, selector))).toBe(true);
  });

  it.each(['button', 'link', 'menuitem', 'slider', 'tab', 'textbox'])(
    'treats role="%s" and its children as interactive',
    (role) => {
      const html = `<div role="${role}"><span id="t">x</span></div>`;
      expect(isInteractiveTarget(inside(html, ''))).toBe(true);
      expect(isInteractiveTarget(inside(html, '#t'))).toBe(true);
    },
  );

  it.each([
    ['a plain div', '<div>Leitura</div>', ''],
    ['a paragraph inside a plain div', '<div><p id="t">texto</p></div>', '#t'],
    ['an anchor without href', '<a name="marca">âncora</a>', ''],
    ['a span with a non-interactive role', '<span role="presentation">x</span>', ''],
    ['a generic section', '<section><article id="t">x</article></section>', '#t'],
  ])('treats %s as not interactive', (_name, html, selector) => {
    expect(isInteractiveTarget(inside(html, selector))).toBe(false);
  });

  it('returns false for non-element targets', () => {
    expect(isInteractiveTarget(null)).toBe(false);
    expect(isInteractiveTarget(window)).toBe(false);
    expect(isInteractiveTarget(document)).toBe(false);
  });

  it('resolves a text node to its parent element', () => {
    const button = elementFromHtml('<button>Ok</button>');
    const div = elementFromHtml('<div>texto</div>');
    expect(isInteractiveTarget(button.firstChild)).toBe(true);
    expect(isInteractiveTarget(div.firstChild)).toBe(false);
  });
});

describe('hasTextSelection', () => {
  function selection(
    isCollapsed: boolean,
    text: string,
  ): Pick<Selection, 'isCollapsed' | 'toString'> {
    return { isCollapsed, toString: () => text };
  }

  it('returns false for no selection', () => {
    expect(hasTextSelection(null)).toBe(false);
  });

  it('returns false for a collapsed selection (a caret)', () => {
    expect(hasTextSelection(selection(true, 'texto'))).toBe(false);
    expect(hasTextSelection(selection(true, ''))).toBe(false);
  });

  it('returns false when the selected text is empty or whitespace only', () => {
    expect(hasTextSelection(selection(false, ''))).toBe(false);
    expect(hasTextSelection(selection(false, '   \n\t '))).toBe(false);
  });

  it('returns true for a non-collapsed selection with text', () => {
    expect(hasTextSelection(selection(false, 'uma frase'))).toBe(true);
    expect(hasTextSelection(selection(false, '  a  '))).toBe(true);
  });

  it('works with a real DOM selection', () => {
    const paragraph = track(document.createElement('p'));
    paragraph.textContent = 'Texto selecionável';
    const selected = document.createRange();
    selected.selectNodeContents(paragraph);
    const domSelection = window.getSelection();
    expect(domSelection).not.toBeNull();
    if (domSelection === null) return;
    domSelection.removeAllRanges();
    domSelection.addRange(selected);
    expect(hasTextSelection(domSelection)).toBe(true);

    const caret = document.createRange();
    caret.setStart(paragraph.firstChild as Node, 1);
    caret.collapse(true);
    domSelection.removeAllRanges();
    domSelection.addRange(caret);
    expect(hasTextSelection(domSelection)).toBe(false);
    domSelection.removeAllRanges();
  });
});
