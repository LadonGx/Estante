import type { PdfAction } from './types';

/** Input types that are not text fields: reader shortcuts keep working while they have focus. */
const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  'checkbox',
  'radio',
  'range',
  'button',
  'submit',
  'reset',
  'file',
  'color',
  'image',
  'hidden',
]);

const KEY_ACTIONS: ReadonlyMap<string, PdfAction> = new Map<string, PdfAction>([
  ['PageUp', 'previousPage'],
  ['PageDown', 'nextPage'],
  ['Home', 'firstPage'],
  ['End', 'lastPage'],
  ['+', 'zoomIn'],
  ['=', 'zoomIn'],
  ['-', 'zoomOut'],
  ['\u2212', 'zoomOut'],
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
]);

const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  '[contenteditable]',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="slider"]',
  '[role="tab"]',
  '[role="textbox"]',
  'label',
  'summary',
].join(', ');

/** An element of any document: duck-typed so nodes of another realm are not rejected. */
function asElement(target: EventTarget | null): Element | null {
  if (typeof target !== 'object' || target === null) return null;
  if (!('nodeType' in target)) return null;
  if (target.nodeType === 1) return target as Element;
  if (target.nodeType === 3) {
    const text = target as unknown as { parentElement?: Element | null };
    return text.parentElement ?? null;
  }
  return null;
}

function isContentEditableElement(element: Element): boolean {
  if ((element as HTMLElement).isContentEditable === true) return true;
  const editable = element.getAttribute('contenteditable');
  return editable !== null && editable.toLowerCase() !== 'false';
}

/** A text field (or a node inside a contenteditable region) handles its own keys. */
function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = asElement(target);
  if (element === null) return false;

  let current: Element | null = element;
  while (current !== null) {
    if (isContentEditableElement(current)) return true;
    current = current.parentElement;
  }

  const tag = element.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = element.getAttribute('type')?.toLowerCase() ?? 'text';
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * Maps a keydown event to a PDF reader action. `null` leaves the key to the browser (or to the
 * focused control): modifier combos (Ctrl / Meta / Alt), every key while a text field has focus
 * (the page input handles its own Enter / Esc), and keys the reader does not own, including the
 * arrows and Space that keep the native scroll.
 */
export function mapPdfKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>,
): PdfAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTextEntryTarget(event.target)) return null;
  return KEY_ACTIONS.get(event.key) ?? null;
}

/**
 * True when a click on `target`, or on an ancestor of it, belongs to an interactive control
 * (button, link with href, form control, contenteditable, interactive ARIA role, label, summary).
 */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const element = asElement(target);
  if (element === null) return false;
  if (element.closest(INTERACTIVE_SELECTOR) !== null) return true;
  return (element as HTMLElement).isContentEditable === true;
}

/** True when there is a selection with non-whitespace text (copying text must not toggle the HUD). */
export function hasTextSelection(
  selection: Pick<Selection, 'isCollapsed' | 'toString'> | null,
): boolean {
  if (selection === null || selection.isCollapsed) return false;
  return selection.toString().trim().length > 0;
}
