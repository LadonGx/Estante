import type { ReactElement } from 'react';
import type { WorkFile } from '@estante/shared';
import { TECH_LABELS } from '../../constants/labels';
import { Button, Dialog } from '../../ui';
import { formatSize } from './format-size';
import styles from './technical-details-dialog.module.css';

export interface TechnicalDetailsDialogProps {
  file: WorkFile | null;
  onClose: () => void;
}

const countFormatter = new Intl.NumberFormat('pt-BR');

export function TechnicalDetailsDialog({
  file,
  onClose,
}: TechnicalDetailsDialogProps): ReactElement | null {
  if (file === null) {
    return null;
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={TECH_LABELS.title}
      footer={
        <Button variant="primary" onClick={onClose}>
          {TECH_LABELS.close}
        </Button>
      }
    >
      <dl className={styles.list}>
        <div className={styles.row}>
          <dt className={styles.label}>{TECH_LABELS.fileName}</dt>
          <dd className={`${styles.value} ${styles.fileName}`}>{file.fileName}</dd>
        </div>

        <div className={styles.row}>
          <dt className={styles.label}>{TECH_LABELS.format}</dt>
          <dd className={styles.value}>{file.format.toUpperCase()}</dd>
        </div>

        <div className={styles.row}>
          <dt className={styles.label}>{TECH_LABELS.originalFormat}</dt>
          <dd className={styles.value}>{file.originalFormat.toUpperCase()}</dd>
        </div>

        <div className={styles.row}>
          <dt className={styles.label}>{TECH_LABELS.size}</dt>
          <dd className={styles.value}>{formatSize(file.sizeBytes)}</dd>
        </div>

        {file.pageCount !== null ? (
          <div className={styles.row}>
            <dt className={styles.label}>{TECH_LABELS.pages}</dt>
            <dd className={styles.value}>{countFormatter.format(file.pageCount)}</dd>
          </div>
        ) : null}
      </dl>
    </Dialog>
  );
}
