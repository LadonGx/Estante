import type { EpubAction } from './types';

const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set(['checkbox', 'radio', 'range', 'button']);

const LETTER_ACTIONS: Readonly<Record<string, EpubAction>> = {
  x: 'toggleHud',
  t: 'toc',
  c: 'files',
  s: 'appearance',
  f: 'fullscreen',
  '?': 'shortcuts',
};

const KEY_ACTIONS: Readonly<Record<string, EpubAction>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ' ': 'next',
  Home: 'first',
  End: 'last',
};

/** An element of any document: events inside the book iframe come from another realm. */
function asElement(target: EventTarget | null): Element | null {
  if (typeof target !== 'object' || target === null) return null;
  return 'nodeType' in target && target.nodeType === 1 ? (target as Element) : null;
}

/** Duck-typed on purpose: `instanceof HTMLElement` is false for nodes of the book iframe. */
function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = asElement(target);
  if (element === null) return false;
  if ((element as HTMLElement).isContentEditable === true) return true;
  const editable = element.getAttribute('contenteditable');
  if (editable !== null && editable.toLowerCase() !== 'false') return true;

  const tag = element.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = element.getAttribute('type')?.toLowerCase() ?? 'text';
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * Maps a keydown event (of the app window or of the book iframe) to a reader action. `null` leaves
 * the key to the browser: modifier combos and every key typed into a text field, except Esc.
 */
export function mapEpubKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>,
): EpubAction | null {
  if (event.key === 'Escape') return 'escape';
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTextEntryTarget(event.target)) return null;

  return LETTER_ACTIONS[event.key.toLowerCase()] ?? KEY_ACTIONS[event.key] ?? null;
}

/** Maps a tap at `clientX` (0..`width`) across the reading stage: left third, center, right third. */
export function mapEpubTap(clientX: number, width: number): 'left' | 'toggleHud' | 'right' {
  if (!(width > 0)) return 'toggleHud';
  const ratio = clientX / width;
  if (ratio < 1 / 3) return 'left';
  if (ratio < 2 / 3) return 'toggleHud';
  return 'right';
}

/**
 * True when a click inside the book must not turn the page: it hit a link (foliate handles those)
 * or it ended a text selection.
 */
export function shouldIgnoreBookClick(event: MouseEvent, doc: Document): boolean {
  const target = asElement(event.target);
  if (target?.closest('a[href]')) return true;
  const selection = doc.getSelection();
  return selection !== null && selection.toString() !== '';
}

export interface TapPosition {
  /** Horizontal position of the tap inside the reading stage. */
  x: number;
  /** Width of the reading stage. */
  width: number;
}

/**
 * Where a click inside the book landed, relative to the reading stage. The paginator stretches its
 * iframe over *all* the pages of the section, so `clientX` (iframe-relative) says nothing about
 * the visible page: the iframe's own offset and the stage rectangle (`foliate-view`) are used. A
 * fixed layout scales its iframes, so `clientX` is scaled the same way. A stage with no layout,
 * or an iframe that cannot be reached, falls back to the iframe's viewport.
 */
export function tapPosition(event: MouseEvent, doc: Document, stage: Element | null): TapPosition {
  const view = doc.defaultView;
  const stageRect = stage?.getBoundingClientRect();
  const frame = view?.frameElement ?? null;
  if (stageRect && stageRect.width > 0 && frame) {
    const frameRect = frame.getBoundingClientRect();
    // The rectangle is the scaled one, the layout width is not.
    const layoutWidth = (frame as HTMLElement).offsetWidth;
    const scale = layoutWidth > 0 && frameRect.width > 0 ? frameRect.width / layoutWidth : 1;
    return { x: frameRect.left + event.clientX * scale - stageRect.left, width: stageRect.width };
  }
  return { x: event.clientX, width: view?.innerWidth ?? 0 };
}
