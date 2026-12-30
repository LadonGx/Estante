import { SPACE_CONTROL_SELECTOR } from '../visual/input-map';

const PANEL_SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  ' ',
  'Home',
  'End',
]);

/**
 * `instanceof` is false for what comes from the document of the book, in its iframe: it is outside
 * any panel, so its scroll keys are prevented like those of the page behind.
 */
function isTextEntryElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = target.getAttribute('type')?.toLowerCase() ?? 'text';
    return !['checkbox', 'radio', 'range', 'button'].includes(type);
  }
  return false;
}

function findScrollableInPanel(target: EventTarget | null, panelEl: Element): HTMLElement | null {
  let node = target instanceof Element ? target : null;
  while (node && node !== panelEl) {
    if (node instanceof HTMLElement) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        return node;
      }
    }
    node = node.parentElement;
  }
  return null;
}

function findPanelBody(panelEl: Element): HTMLElement | null {
  const explicit = panelEl.querySelector<HTMLElement>('[data-panel-body]');
  if (explicit) return explicit;
  for (const candidate of panelEl.querySelectorAll<HTMLElement>('div')) {
    const overflowY = window.getComputedStyle(candidate).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return candidate;
  }
  return null;
}

/**
 * Keeps scroll keys from scrolling the reading document while any panel is open, while preserving
 * native text editing, button/control activation and scrolling inside the panel's own scroll box.
 */
export function guardPanelScrollKey(event: KeyboardEvent): boolean {
  if (!PANEL_SCROLL_KEYS.has(event.key)) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isTextEntryElement(event.target)) return false;

  const targetEl = event.target instanceof Element ? event.target : null;
  const panelEl = targetEl?.closest('[role="dialog"], dialog[open]') ?? null;

  // Focus is outside any open panel (e.g. on the reading page behind the desktop drawer).
  if (!panelEl) {
    event.preventDefault();
    return true;
  }

  // Space activates focused interactive controls inside the panel.
  if (event.key === ' ' && targetEl?.closest(SPACE_CONTROL_SELECTOR) !== null) {
    return false;
  }

  const scroller = findScrollableInPanel(event.target, panelEl);
  const movesUp =
    event.key === 'ArrowUp' ||
    event.key === 'PageUp' ||
    event.key === 'Home' ||
    (event.key === ' ' && event.shiftKey);
  const movesDown =
    event.key === 'ArrowDown' ||
    event.key === 'PageDown' ||
    event.key === 'End' ||
    (event.key === ' ' && !event.shiftKey);

  if (scroller) {
    const atTop = scroller.scrollTop <= 0;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
    if ((movesUp && atTop) || (movesDown && atBottom)) {
      event.preventDefault();
    }
    return true;
  }

  // Focus is on the panel header/title or inside a non-overflowing body: never scroll the document.
  event.preventDefault();
  const body = findPanelBody(panelEl);
  if (body && body.scrollHeight > body.clientHeight + 1) {
    const step = Math.round(body.clientHeight * 0.85);
    switch (event.key) {
      case 'ArrowDown':
        body.scrollTop += 48;
        break;
      case 'ArrowUp':
        body.scrollTop -= 48;
        break;
      case 'PageDown':
        body.scrollTop += step;
        break;
      case 'PageUp':
        body.scrollTop -= step;
        break;
      case ' ':
        body.scrollTop += event.shiftKey ? -step : step;
        break;
      case 'Home':
        body.scrollTop = 0;
        break;
      case 'End':
        body.scrollTop = body.scrollHeight;
        break;
      default:
        break;
    }
  }
  return true;
}
