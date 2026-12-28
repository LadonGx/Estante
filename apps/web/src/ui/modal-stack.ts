/**
 * Open modal dialogs, oldest first. Everything outside the last one is inert and painted under its
 * backdrop, so whatever must stay usable (the toasts) has to move inside it.
 */

export type ModalKind = 'dialog' | 'sheet';

const openDialogs: { dialog: HTMLElement; kind: ModalKind }[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Call after `showModal()`; the returned function is for when the dialog closes. */
export function registerModalDialog(dialog: HTMLElement, kind: ModalKind = 'dialog'): () => void {
  const entry = { dialog, kind };
  openDialogs.push(entry);
  notify();
  return () => {
    const index = openDialogs.indexOf(entry);
    if (index !== -1) openDialogs.splice(index, 1);
    notify();
  };
}

function topEntry() {
  return openDialogs.findLast((entry) => entry.dialog.isConnected);
}

export function topModalDialog(): HTMLElement | null {
  return topEntry()?.dialog ?? null;
}

export function topModalIsSheet(): boolean {
  return topEntry()?.kind === 'sheet';
}

export function subscribeModalDialogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
