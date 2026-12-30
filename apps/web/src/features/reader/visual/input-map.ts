import type { InputContext, ReaderAction } from './types';

const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set(['checkbox', 'radio', 'range', 'button']);

const LETTER_ACTIONS: Readonly<Record<string, ReaderAction>> = {
  x: 'toggleHud',
  c: 'files',
  s: 'settings',
  f: 'fullscreen',
  p: 'autoRead',
  '?': 'shortcuts',
};

/** `=` counts as `+`, and `_` and the minus sign as `-`, because of keyboard layouts. */
const ZOOM_ACTIONS: Readonly<Record<string, ReaderAction>> = {
  '+': 'zoomIn',
  '=': 'zoomIn',
  '-': 'zoomOut',
  _: 'zoomOut',
  '−': 'zoomOut',
};

/** What Space presses when it has the focus: not a link, which it does not open. */
const SPACE_PRESSED_SELECTOR =
  'button, summary, input, [role="button"], [role="radio"], [role="checkbox"], [role="switch"]';

/** Where Space is left alone in the strip and in the panels, links included. */
export const SPACE_CONTROL_SELECTOR = `${SPACE_PRESSED_SELECTOR}, a[href], [role="link"]`;

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const editable = target.getAttribute('contenteditable');
  if (editable !== null && editable.toLowerCase() !== 'false') return true;

  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = target.getAttribute('type')?.toLowerCase() ?? 'text';
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function mapHorizontalKey(key: string, direction: InputContext['direction']): ReaderAction {
  const forward = direction === 'ltr' ? 'ArrowRight' : 'ArrowLeft';
  const backward = direction === 'ltr' ? 'ArrowLeft' : 'ArrowRight';
  if (key === forward) return 'next';
  if (key === backward) return 'prev';
  return null;
}

/** Maps a keydown event to a reader action; `null` leaves the key to the browser. */
export function mapKey(
  event: Pick<KeyboardEvent, 'key' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'> & {
    shiftKey?: boolean;
  },
  ctx: InputContext,
): ReaderAction {
  if (event.key === 'Escape') return 'escape';
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTextEntryTarget(event.target)) return null;

  const action = LETTER_ACTIONS[event.key.toLowerCase()] ?? ZOOM_ACTIONS[event.key];
  if (action) return action;

  const spaceControl = ctx.mode === 'longStrip' ? SPACE_CONTROL_SELECTOR : SPACE_PRESSED_SELECTOR;
  if (
    event.key === ' ' &&
    event.target instanceof Element &&
    event.target.closest(spaceControl) !== null
  ) {
    return null;
  }

  if (ctx.mode === 'longStrip') {
    switch (event.key) {
      case ' ':
        return event.shiftKey ? 'scrollUp' : 'scrollDown';
      case 'PageDown':
      case 'ArrowDown':
        return 'scrollDown';
      case 'PageUp':
      case 'ArrowUp':
        return 'scrollUp';
      case 'Home':
        return 'first';
      case 'End':
        return 'last';
      default:
        return null;
    }
  }

  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowRight':
      return mapHorizontalKey(event.key, ctx.direction);
    case ' ':
    case 'PageDown':
      return 'next';
    case 'PageUp':
      return 'prev';
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    default:
      return null;
  }
}

/** Maps a tap at `xRatio` (0..1 across the reading area) to a reader action: 30% sides, 40% center. */
export function mapTap(xRatio: number, ctx: InputContext): ReaderAction {
  if (ctx.mode === 'longStrip') return 'toggleHud';

  const zone = xRatio < 0.3 ? 'left' : xRatio > 0.7 ? 'right' : 'middle';
  if (zone === 'middle') return 'toggleHud';

  const isForward = (zone === 'right') === (ctx.direction === 'ltr');
  return isForward ? 'next' : 'prev';
}

/** Maps a horizontal swipe (`deltaX`, positive to the right) to a reader action. */
export function mapSwipe(deltaX: number, ctx: InputContext): ReaderAction {
  if (ctx.mode === 'longStrip' || Math.abs(deltaX) < 50) return null;

  const movingLeft = deltaX < 0;
  const isForward = movingLeft === (ctx.direction === 'ltr');
  return isForward ? 'next' : 'prev';
}
