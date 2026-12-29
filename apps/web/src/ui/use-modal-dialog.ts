import { useEffect, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, RefObject, SyntheticEvent } from 'react';
import { registerModalDialog, topModalDialog, type ModalKind } from './modal-stack';

/** How long after a full screen change an Esc still counts as the one that caused it. */
const FULLSCREEN_ESCAPE_MS = 300;

let lastFullscreenChange = Number.NEGATIVE_INFINITY;

// Once for the whole module: a change is noticed also while no dialog is open.
if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', () => {
    lastFullscreenChange = performance.now();
  });
}

/**
 * Esc pressed in full screen belongs to the browser: `document.fullscreenElement` is set, or
 * `fullscreenchange` fired in the last 300 ms.
 */
export function isFullscreenEscape(): boolean {
  if (document.fullscreenElement) return true;
  return performance.now() - lastFullscreenChange <= FULLSCREEN_ESCAPE_MS;
}

export interface ModalDialogProps {
  onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onClose: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
  onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

/**
 * The behavior of a modal `<dialog>`: `showModal()` while `open`, Esc and a click on the backdrop
 * ask to close, and the focus goes back to where it was. Esc in full screen does not close it.
 */
export function useModalDialog(
  open: boolean,
  onClose: () => void,
  kind: ModalKind,
): { dialogRef: RefObject<HTMLDialogElement | null>; dialogProps: ModalDialogProps } {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const escapeHandledRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!dialog.open) {
      dialog.showModal();
    }
    const unregister = registerModalDialog(dialog, kind);

    return () => {
      // First, so the toasts leave the dialog before it closes.
      unregister();
      if (dialog.open) {
        dialog.close();
      }
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      previousFocus?.focus();
    };
  }, [open, kind]);

  return {
    dialogRef,
    dialogProps: {
      onCancel(event) {
        event.preventDefault();
        if (dialogRef.current !== topModalDialog()) return;
        event.stopPropagation();
        if (escapeHandledRef.current || isFullscreenEscape()) return;
        onClose();
      },
      // The browser may close without asking (a `cancel` it does not let us prevent).
      onClose(event) {
        const dialog = dialogRef.current;
        // `dialog.open` again: the event of an earlier `close()` arrives after the dialog reopened.
        if (!dialog || event.target !== dialog || !open || dialog.open) return;
        if (isFullscreenEscape()) {
          dialog.showModal();
          return;
        }
        onClose();
      },
      onKeyDown(event) {
        if (event.key !== 'Escape') return;
        if (dialogRef.current !== topModalDialog()) return;
        // Also stops the native close that would follow the key.
        event.preventDefault();
        event.stopPropagation();
        if (isFullscreenEscape()) return;
        escapeHandledRef.current = true;
        queueMicrotask(() => {
          escapeHandledRef.current = false;
        });
        onClose();
      },
      onClick(event) {
        if (event.target === dialogRef.current) {
          onClose();
        }
      },
    },
  };
}
