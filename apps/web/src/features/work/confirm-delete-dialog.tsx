import type { ReactElement } from 'react';
import { FILE_LIST_LABELS } from '../../constants/labels';
import { Button, Dialog } from '../../ui';
import styles from './confirm-delete-dialog.module.css';

export interface ConfirmDeleteDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Destructive confirmation shared by the file list and the work's "Excluir obra" action. */
export function ConfirmDeleteDialog({
  open,
  title,
  message,
  confirmLabel,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDeleteDialogProps): ReactElement {
  function handleClose(): void {
    if (busy) return;
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={busy}>
            {FILE_LIST_LABELS.cancel}
          </Button>
          <Button
            variant="ghost"
            className={styles.dangerButton}
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className={styles.message}>{message}</p>
    </Dialog>
  );
}
