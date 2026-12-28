import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import { sortWorkFiles, type WorkFile } from '@estante/shared';
import { SHEET_QUERY, useMediaQuery } from '../../app/use-media-query';
import { TECH_LABELS } from '../../constants/labels';
import { Dialog, Sheet, Tabs } from '../../ui';
import { formatSize } from './format-size';
import styles from './technical-details-dialog.module.css';

export interface TechnicalDetailsDialogProps {
  /** Nothing is shown when empty. */
  files: readonly WorkFile[];
  /** The file the pills start on; the first in reading order by default. */
  initialFileId?: string;
  onClose: () => void;
}

const countFormatter = new Intl.NumberFormat('pt-BR');
const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** "Detalhes do arquivo": a sheet where the design asks for one, a dialog otherwise. */
export function TechnicalDetailsDialog(props: TechnicalDetailsDialogProps): ReactElement | null {
  // Mounted only while there is something to show, so every opening starts on `initialFileId`.
  return props.files.length === 0 ? null : <FileDetails {...props} />;
}

function FileDetails({
  files,
  initialFileId,
  onClose,
}: TechnicalDetailsDialogProps): ReactElement | null {
  // Decided when it opens: the on-screen keyboard must not swap one for the other.
  const [isSheet] = useState(useMediaQuery(SHEET_QUERY));
  const prefix = useId();
  const [selectedId, setSelectedId] = useState(initialFileId);

  const ordered = sortWorkFiles(files);
  const file = ordered.find((candidate) => candidate.id === selectedId) ?? ordered[0];
  if (file === undefined) return null;

  const format = file.format.toUpperCase();
  const rows: [label: string, value: string, className?: string][] = [
    [TECH_LABELS.format, format],
    [
      TECH_LABELS.originalFormat,
      file.originalFormat === file.format
        ? format
        : TECH_LABELS.converted(file.originalFormat.toUpperCase(), format),
    ],
    [TECH_LABELS.fileName, file.fileName, styles.fileName],
    ...(file.pageCount === null
      ? []
      : [[TECH_LABELS.pages, countFormatter.format(file.pageCount)] as [string, string]]),
    [TECH_LABELS.size, formatSize(file.sizeBytes)],
    [TECH_LABELS.importedAt, dateFormatter.format(new Date(file.importedAt))],
  ];

  const hasPills = ordered.length > 1;
  const content = (
    <div className={styles.content}>
      {hasPills && (
        <Tabs
          items={ordered.map((candidate) => ({ id: candidate.id, label: candidate.label }))}
          value={file.id}
          onChange={setSelectedId}
          aria-label={TECH_LABELS.files}
          idPrefix={prefix}
        />
      )}
      <div
        {...(hasPills
          ? {
              role: 'tabpanel',
              id: `${prefix}-panel-${file.id}`,
              'aria-labelledby': `${prefix}-tab-${file.id}`,
            }
          : {})}
      >
        <dl className={styles.list}>
          {rows.map(([label, value, className]) => (
            <div key={label} className={styles.row}>
              <dt className={styles.label}>{label}</dt>
              <dd className={className ? `${styles.value} ${className}` : styles.value}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );

  const Modal = isSheet ? Sheet : Dialog;
  return (
    <Modal open onClose={onClose} title={TECH_LABELS.title}>
      {content}
    </Modal>
  );
}
