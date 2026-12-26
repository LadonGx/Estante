/**
 * Open modal dialogs, oldest first. Everything outside the last one is inert and painted under its
 * backdrop, so whatever must stay usable (the toasts) has to move inside it.
 */

const openDialogs: HTMLElement[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Call after `showModal()`; the returned function is for when the dialog closes. */
export function registerModalDialog(dialog: HTMLElement): () => void {
  openDialogs.push(dialog);
  notify();
  return () => {
    const index = openDialogs.lastIndexOf(dialog);
    if (index !== -1) openDialogs.splice(index, 1);
    notify();
  };
}

export function topModalDialog(): HTMLElement | null {
  return openDialogs.findLast((dialog) => dialog.isConnected) ?? null;
}

export function subscribeModalDialogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
