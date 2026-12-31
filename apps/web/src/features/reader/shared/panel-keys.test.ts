import { afterEach, describe, expect, it } from 'vitest';
import { guardPanelScrollKey } from './panel-keys';

afterEach(() => {
  document.body.innerHTML = '';
});

/** The event as a listener gets it, with `target` set by the dispatch. */
function press(target: Element, key: string): { event: KeyboardEvent; guarded: boolean } {
  const view = target.ownerDocument.defaultView!;
  const event = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  let guarded = false;
  target.addEventListener('keydown', () => (guarded = guardPanelScrollKey(event)), { once: true });
  target.dispatchEvent(event);
  return { event, guarded };
}

describe('guardPanelScrollKey', () => {
  it('stops a scroll key of the page behind a panel', () => {
    const { event, guarded } = press(document.body, 'PageDown');

    expect(guarded).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves other keys and text fields alone', () => {
    document.body.innerHTML = '<input type="text" />';

    expect(press(document.body, 'a').guarded).toBe(false);
    expect(press(document.querySelector('input')!, 'ArrowDown').event.defaultPrevented).toBe(false);
  });

  it('treats what comes from the document of a book, in its iframe, as outside any panel', () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const book = frame.contentDocument!;
    // Even markup that looks like a panel, or like a field, in the book.
    book.body.innerHTML = '<div><input type="text" /></div>';

    for (const target of [book.body, book.querySelector('input')!]) {
      expect(target instanceof HTMLElement).toBe(false);
      const { event, guarded } = press(target, ' ');
      expect(guarded).toBe(true);
      expect(event.defaultPrevented).toBe(true);
    }
  });
});
