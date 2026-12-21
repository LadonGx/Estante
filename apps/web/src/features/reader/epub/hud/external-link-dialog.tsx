import type { ReactElement } from 'react';
import { EPUB_LABELS } from '../../../../constants/labels';
import { Button, Dialog } from '../../../../ui';
import styles from './external-link-dialog.module.css';

export interface ExternalLinkDialogProps {
  href: string | null;
  onConfirm(): void;
  onCancel(): void;
}

function formatLinkHost(href: string): string {
  try {
    const parsed = new URL(href);
    return parsed.host || href;
  } catch {
    return href;
  }
}

export function ExternalLinkDialog({
  href,
  onConfirm,
  onCancel,
}: ExternalLinkDialogProps): ReactElement {
  const host = href !== null ? formatLinkHost(href) : null;

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <Dialog
        open={href !== null}
        onClose={onCancel}
        title={EPUB_LABELS.externalLinkTitle}
        footer={
          <>
            <Button variant="secondary" onClick={onCancel}>
              {EPUB_LABELS.cancel}
            </Button>
            <Button variant="primary" onClick={onConfirm}>
              {EPUB_LABELS.openLink}
            </Button>
          </>
        }
      >
        {host !== null ? <p className={styles.host}>{host}</p> : null}
      </Dialog>
    </div>
  );
}
