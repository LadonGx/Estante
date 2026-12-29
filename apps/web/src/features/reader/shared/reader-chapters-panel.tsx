import { useEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import type { Progress, WorkFile } from '@estante/shared';
import { readerPath } from '../../../app/routes';
import type { ReaderLayout } from '../../../app/use-media-query';
import { FILE_LIST_LABELS, READER_CONTROLS_LABELS } from '../../../constants/labels';
import { Sheet } from '../../../ui';
import { getFileRowVisualState } from '../../work/file-row';
import { ReaderDrawer } from './reader-drawer';
import { IconCheck } from './reader-icons';
import styles from './reader-chapters-panel.module.css';

export interface ReaderChaptersPanelProps {
  open: boolean;
  layout: ReaderLayout;
  noun: 'chapters' | 'volumes';
  workTitle: string;
  files: readonly WorkFile[];
  currentFileId: string;
  progress: readonly Progress[];
  /** Live progress text for the open file, e.g. "Pág. 14 de 24". */
  currentProgressText: string;
  onClose: () => void;
}

/**
 * Scrolls `row` into view inside its nearest scrollable panel container only, never calling
 * `scrollIntoView` (which would also scroll the document behind the drawer).
 */
function scrollRowIntoContainer(row: HTMLElement): void {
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

function ChaptersList({
  files,
  currentFileId,
  progress,
  currentProgressText,
  onClose,
}: Pick<
  ReaderChaptersPanelProps,
  'files' | 'currentFileId' | 'progress' | 'currentProgressText' | 'onClose'
>): ReactElement {
  const currentRef = useRef<HTMLAnchorElement>(null);

  const progressByFileId = useMemo(() => {
    const map = new Map<string, Progress>();
    for (const row of progress) {
      map.set(row.workFileId, row);
    }
    return map;
  }, [progress]);

  useEffect(() => {
    const row = currentRef.current;
    if (row) scrollRowIntoContainer(row);
  }, [currentFileId]);

  return (
    <ul className={styles.list}>
      {files.map((file) => {
        const isCurrent = file.id === currentFileId;
        const state = getFileRowVisualState(progressByFileId.get(file.id) ?? null);
        const metadataTitle = file.title?.trim() ?? '';
        const showTitle = metadataTitle.length > 0 && metadataTitle !== file.label;

        const rowClassName = [
          styles.link,
          isCurrent ? styles.current : state.kind === 'completed' ? styles.completed : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <li key={file.id} className={styles.row}>
            <Link
              ref={isCurrent ? currentRef : undefined}
              to={readerPath(file.id)}
              className={rowClassName}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={isCurrent ? onClose : undefined}
            >
              <span className={styles.text}>
                <span className={styles.label}>{file.label}</span>
                {showTitle ? <span className={styles.subtitle}>{metadataTitle}</span> : null}
                {isCurrent ? (
                  <span className="visually-hidden">{READER_CONTROLS_LABELS.currentChapter}</span>
                ) : null}
              </span>

              <span className={styles.state}>
                {isCurrent ? (
                  <span className={styles.currentProgress}>{currentProgressText}</span>
                ) : state.kind === 'completed' ? (
                  <span
                    className={styles.completedMark}
                    role="img"
                    aria-label={FILE_LIST_LABELS.read}
                  >
                    <IconCheck size={16} />
                  </span>
                ) : state.kind === 'in-progress' ? (
                  <span className={styles.progressText}>{state.label}</span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ReaderChaptersPanel({
  open,
  layout,
  noun,
  workTitle,
  files,
  currentFileId,
  progress,
  currentProgressText,
  onClose,
}: ReaderChaptersPanelProps): ReactElement | null {
  const title =
    noun === 'volumes' ? READER_CONTROLS_LABELS.volumes : READER_CONTROLS_LABELS.chapters;

  if (layout === 'desktop') {
    if (!open) return null;
    return (
      <ReaderDrawer title={title} subtitle={workTitle} onClose={onClose}>
        <ChaptersList
          files={files}
          currentFileId={currentFileId}
          progress={progress}
          currentProgressText={currentProgressText}
          onClose={onClose}
        />
      </ReaderDrawer>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle={workTitle} backdrop="light">
      <ChaptersList
        files={files}
        currentFileId={currentFileId}
        progress={progress}
        currentProgressText={currentProgressText}
        onClose={onClose}
      />
    </Sheet>
  );
}
