import { useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent, DragEvent, ReactElement } from 'react';
import { NAV_LABELS } from '../../constants/labels';
import { Button, IconImport, Pill, ProgressBar, type PillTone } from '../../ui';
import {
  getImportQueue,
  type BatchComicKind,
  type ImportQueue,
  type ImportQueueItem,
} from './import-queue';
import { IMPORT_STATE_LABELS, type ImportState } from './messages';
import styles from './import-page.module.css';

export interface ImportPageProps {
  queue?: ImportQueue;
}

const BATCH_KIND_OPTIONS: readonly { value: BatchComicKind; label: string }[] = [
  { value: 'comic', label: 'HQ' },
  { value: 'manga', label: 'Mangá' },
];

function formatQueueItemStatus(item: ImportQueueItem): string {
  if (item.state === 'error') {
    return item.message
      ? `${IMPORT_STATE_LABELS.error}: ${item.message}`
      : IMPORT_STATE_LABELS.error;
  }
  return IMPORT_STATE_LABELS[item.state];
}

function toneForState(state: ImportState): PillTone {
  switch (state) {
    case 'done':
      return 'success';
    case 'reading':
    case 'converting':
    case 'extracting':
    case 'saving':
      return 'accent';
    case 'error':
      return 'warning';
    case 'queued':
    case 'duplicate':
    case 'cancelled':
      return 'neutral';
  }
}

export function ImportPage({ queue }: ImportPageProps = {}): ReactElement {
  const activeQueue = queue ?? getImportQueue();
  const items = useSyncExternalStore(
    activeQueue.subscribe,
    activeQueue.getSnapshot,
    activeQueue.getSnapshot,
  );

  const [batchKind, setBatchKind] = useState<BatchComicKind>('comic');
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function enqueueFiles(fileList: FileList | null): void {
    if (!fileList || fileList.length === 0) {
      return;
    }
    activeQueue.add(Array.from(fileList), batchKind);
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    enqueueFiles(event.currentTarget.files);
    event.currentTarget.value = '';
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    enqueueFiles(event.dataTransfer.files);
  }

  const dropZoneClassName = [styles.dropZone, isDragging ? styles.dropZoneActive : '']
    .filter(Boolean)
    .join(' ');

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{NAV_LABELS.import}</h1>

      <div
        role="radiogroup"
        aria-labelledby="import-batch-kind-label"
        className={styles.selectorGroup}
      >
        <span id="import-batch-kind-label" className={styles.selectorLabel}>
          Quadrinhos sem tipo nos metadados:
        </span>
        <div className={styles.selectorOptions}>
          {BATCH_KIND_OPTIONS.map((option) => (
            <label key={option.value} className={styles.selectorOption}>
              <input
                type="radio"
                name="batch-comic-kind"
                value={option.value}
                checked={batchKind === option.value}
                onChange={() => setBatchKind(option.value)}
                className={styles.radio}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div
        className={dropZoneClassName}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <span className={styles.dropIcon} aria-hidden="true">
          <IconImport />
        </span>
        <p className={styles.dropTitle}>Arraste arquivos aqui ou escolha do dispositivo</p>
        <p className={styles.dropHint}>Formatos aceitos: CBZ, CBR, EPUB e PDF</p>
        <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
          Selecionar arquivos
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".cbz,.cbr,.epub,.pdf"
          onChange={handleInputChange}
          className={styles.fileInput}
          tabIndex={-1}
          aria-label="Selecionar arquivos para importar"
        />
      </div>

      <div className={styles.queueRegion} aria-live="polite" aria-atomic="false">
        {items.length > 0 && (
          <>
            <h2 className={styles.queueHeading}>Fila de importação</h2>
            <ul className={styles.queueList}>
              {items.map((item) => {
                const statusText = formatQueueItemStatus(item);
                const showReadingProgress =
                  item.state === 'reading' && typeof item.percent === 'number';
                const clampedPercent = showReadingProgress
                  ? Math.min(100, Math.max(0, Math.round(item.percent ?? 0)))
                  : 0;

                return (
                  <li key={item.id} className={styles.queueItem}>
                    <div className={styles.queueRow}>
                      <span className={styles.fileName}>{item.fileName}</span>
                      <Pill tone={toneForState(item.state)}>{statusText}</Pill>
                    </div>
                    {showReadingProgress && (
                      <div className={styles.progressRow}>
                        <ProgressBar
                          value={clampedPercent / 100}
                          label={`Lendo ${item.fileName}`}
                        />
                        <span className={styles.percentText}>{clampedPercent}%</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
