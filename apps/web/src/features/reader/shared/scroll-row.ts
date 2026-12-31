/**
 * Scrolls `row` into view inside its nearest scrollable panel container only, never calling
 * `scrollIntoView` (which would also scroll the document behind the drawer).
 */
export function scrollRowIntoContainer(row: HTMLElement): void {
  let parent = row.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') {
      const containerRect = parent.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const relativeTop = rowRect.top - containerRect.top + parent.scrollTop;
      const target = relativeTop - (parent.clientHeight - rowRect.height) / 2;
      const maxScroll = Math.max(0, parent.scrollHeight - parent.clientHeight);
      parent.scrollTop = Math.max(0, Math.min(maxScroll, target));
      return;
    }
    parent = parent.parentElement;
  }
}
