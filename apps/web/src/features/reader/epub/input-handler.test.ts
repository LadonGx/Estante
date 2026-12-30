import { afterEach, describe, expect, it } from 'vitest';
import { mapEpubKey, mapEpubTap, shouldIgnoreBookClick, tapPosition } from './input-handler';

function key(
  value: string,
  overrides: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>> = {},
): Parameters<typeof mapEpubKey>[0] {
  return { key: value, ctrlKey: false, metaKey: false, altKey: false, target: null, ...overrides };
}

const created: HTMLElement[] = [];

function track<T extends HTMLElement>(element: T): T {
  document.body.append(element);
  created.push(element);
  return element;
}

/** A real iframe: its document belongs to another realm, like the book's. */
function makeBookFrame(html = '<p id="p">Texto</p><a id="a" href="#x">link</a>'): {
  frame: HTMLIFrameElement;
  doc: Document;
} {
  const frame = track(document.createElement('iframe'));
  const doc = frame.contentDocument!;
  doc.body.innerHTML = html;
  return { frame, doc };
}

function clickOn(target: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  for (const element of created.splice(0)) element.remove();
});

describe('mapEpubKey', () => {
  it.each([
    ['ArrowLeft', 'left'],
    ['ArrowRight', 'right'],
    [' ', 'next'],
    ['Home', 'first'],
    ['End', 'last'],
    ['Escape', 'escape'],
  ] as const)('maps %j to %s', (value, action) => {
    expect(mapEpubKey(key(value))).toBe(action);
  });

  it.each([
    ['x', 'toggleHud'],
    ['t', 'toc'],
    ['c', 'files'],
    ['s', 'appearance'],
    ['f', 'fullscreen'],
    ['?', 'shortcuts'],
  ] as const)('maps the letter %s in both cases to %s', (letter, action) => {
    expect(mapEpubKey(key(letter))).toBe(action);
    expect(mapEpubKey(key(letter.toUpperCase()))).toBe(action);
  });

  it('returns null for keys it does not own', () => {
    for (const other of ['a', 'Enter', 'Tab', 'PageDown', 'ArrowUp', '1']) {
      expect(mapEpubKey(key(other))).toBeNull();
    }
  });

  it('ignores combinations with Ctrl, Meta or Alt, except Esc', () => {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      expect(mapEpubKey(key('f', { [modifier]: true }))).toBeNull();
      expect(mapEpubKey(key('ArrowRight', { [modifier]: true }))).toBeNull();
      expect(mapEpubKey(key(' ', { [modifier]: true }))).toBeNull();
    }
    expect(mapEpubKey(key('Escape', { ctrlKey: true }))).toBe('escape');
  });

  it('keeps Shift out of the modifiers (the "?" key needs it)', () => {
    expect(mapEpubKey({ ...key('?'), shiftKey: true } as Parameters<typeof mapEpubKey>[0])).toBe(
      'shortcuts',
    );
  });

  it.each([
    ['input', '<input type="text">'],
    ['input without a type', '<input>'],
    ['search input', '<input type="search">'],
    ['textarea', '<textarea></textarea>'],
    ['select', '<select><option>a</option></select>'],
    ['contenteditable', '<div contenteditable="true">x</div>'],
  ])('ignores every key but Esc while a %s has focus (app window)', (_name, html) => {
    const host = track(document.createElement('div'));
    host.innerHTML = html;
    const target = host.firstElementChild!;
    for (const value of ['x', 't', 'C', ' ', 'ArrowLeft', 'Home']) {
      expect(mapEpubKey(key(value, { target }))).toBeNull();
    }
    expect(mapEpubKey(key('Escape', { target }))).toBe('escape');
  });

  it('ignores letters typed into a field of the book document (another realm)', () => {
    const { doc } = makeBookFrame('<input id="i" type="text"><div id="e" contenteditable></div>');
    const input = doc.getElementById('i')!;
    const editable = doc.getElementById('e')!;
    expect(input instanceof HTMLElement).toBe(false);
    expect(mapEpubKey(key('x', { target: input }))).toBeNull();
    expect(mapEpubKey(key('x', { target: editable }))).toBeNull();
    expect(mapEpubKey(key('x', { target: doc.body }))).toBe('toggleHud');
  });

  it('keeps handling keys when a checkbox, radio, range or button has focus', () => {
    for (const type of ['checkbox', 'radio', 'range', 'button']) {
      const host = track(document.createElement('div'));
      host.innerHTML = `<input type="${type}">`;
      expect(mapEpubKey(key('x', { target: host.firstElementChild! }))).toBe('toggleHud');
    }
  });
});

describe('mapEpubTap', () => {
  it('splits the stage in thirds: left, toggle the HUD, right', () => {
    expect(mapEpubTap(0, 900)).toBe('left');
    expect(mapEpubTap(299, 900)).toBe('left');
    expect(mapEpubTap(300, 900)).toBe('toggleHud');
    expect(mapEpubTap(450, 900)).toBe('toggleHud');
    expect(mapEpubTap(599, 900)).toBe('toggleHud');
    expect(mapEpubTap(600, 900)).toBe('right');
    expect(mapEpubTap(900, 900)).toBe('right');
  });

  it('toggles the HUD when the width is unknown', () => {
    expect(mapEpubTap(10, 0)).toBe('toggleHud');
    expect(mapEpubTap(10, Number.NaN)).toBe('toggleHud');
  });
});

describe('shouldIgnoreBookClick', () => {
  it('ignores a click on a link, or inside one', () => {
    const { doc } = makeBookFrame('<a id="a" href="#x"><em id="em">link</em></a><p id="p">t</p>');
    expect(shouldIgnoreBookClick(clickOn(doc.getElementById('a')!), doc)).toBe(true);
    expect(shouldIgnoreBookClick(clickOn(doc.getElementById('em')!), doc)).toBe(true);
    expect(shouldIgnoreBookClick(clickOn(doc.getElementById('p')!), doc)).toBe(false);
  });

  it('does not treat an anchor without href as a link', () => {
    const { doc } = makeBookFrame('<a id="a" name="mark">anchor</a>');
    expect(shouldIgnoreBookClick(clickOn(doc.getElementById('a')!), doc)).toBe(false);
  });

  it('ignores a click while the book holds a non-empty selection', () => {
    const { doc } = makeBookFrame('<p id="p">Uma frase para selecionar</p>');
    const paragraph = doc.getElementById('p')!;
    const range = doc.createRange();
    range.selectNodeContents(paragraph);
    const selection = doc.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    expect(shouldIgnoreBookClick(clickOn(paragraph), doc)).toBe(true);

    selection.removeAllRanges();
    expect(shouldIgnoreBookClick(clickOn(paragraph), doc)).toBe(false);
  });

  it('does not ignore a collapsed selection (a caret)', () => {
    const { doc } = makeBookFrame('<p id="p">Texto</p>');
    const paragraph = doc.getElementById('p')!;
    const range = doc.createRange();
    range.setStart(paragraph.firstChild!, 2);
    range.collapse(true);
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);

    expect(shouldIgnoreBookClick(clickOn(paragraph), doc)).toBe(false);
  });
});

describe('tapPosition', () => {
  function rect(left: number, width: number): DOMRect {
    return {
      left,
      width,
      right: left + width,
      top: 0,
      bottom: 0,
      height: 0,
      x: left,
      y: 0,
    } as DOMRect;
  }

  it('falls back to the iframe viewport when the stage has no layout', () => {
    const { doc } = makeBookFrame();
    const stage = track(document.createElement('div'));
    const event = clickOn(doc.body, { clientX: 120 });

    const position = tapPosition(event, doc, stage);

    expect(position.x).toBe(120);
    expect(position.width).toBe(doc.defaultView!.innerWidth);
  });

  it('measures against the stage when the iframe spans several pages', () => {
    const { frame, doc } = makeBookFrame();
    const stage = track(document.createElement('div'));
    stage.getBoundingClientRect = () => rect(0, 900);
    // The paginator scrolled the 3rd page into view: the iframe starts 1800 px to the left.
    frame.getBoundingClientRect = () => rect(-1800, 5400);

    // A click on the right of the visible page: 1800 + 700 inside the iframe.
    const event = clickOn(doc.body, { clientX: 2500 });
    const { x, width } = tapPosition(event, doc, stage);

    expect(width).toBe(900);
    expect(x).toBe(700);
    expect(mapEpubTap(x, width)).toBe('right');
  });

  it('scales the click on a fixed layout page drawn smaller than it is', () => {
    const { frame, doc } = makeBookFrame();
    const stage = track(document.createElement('div'));
    stage.getBoundingClientRect = () => rect(0, 390);
    // A 1200 px page drawn at 390 px.
    Object.defineProperty(frame, 'offsetWidth', { value: 1200 });
    frame.getBoundingClientRect = () => rect(0, 390);

    const { x, width } = tapPosition(clickOn(doc.body, { clientX: 600 }), doc, stage);

    expect(x).toBe(195);
    expect(mapEpubTap(x, width)).toBe('toggleHud');
  });

  it('accounts for the stage offset', () => {
    const { frame, doc } = makeBookFrame();
    const stage = track(document.createElement('div'));
    stage.getBoundingClientRect = () => rect(100, 900);
    frame.getBoundingClientRect = () => rect(100, 900);

    const { x, width } = tapPosition(clickOn(doc.body, { clientX: 50 }), doc, stage);

    expect(width).toBe(900);
    expect(x).toBe(50);
    expect(mapEpubTap(x, width)).toBe('left');
  });
});
