import { useEffect, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, RefObject, SyntheticEvent } from 'react';
import { registerModalDialog, topModalDialog, type ModalKind } from './modal-stack';

export interface ModalDialogProps {
  onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
  onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

/**
 * The behavior of a modal `<dialog>`: `showModal()` while `open`, Esc and a click on the backdrop
 * ask to close, and the focus goes back to where it was.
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
        if (escapeHandledRef.current) return;
        onClose();
      },
      onKeyDown(event) {
        if (event.key !== 'Escape') return;
        if (dialogRef.current !== topModalDialog()) return;
        event.preventDefault();
        event.stopPropagation();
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
