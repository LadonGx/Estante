import type { ReactElement } from 'react';
import { EPUB_LABELS } from '../../../../constants/labels';
import styles from './progress-chip.module.css';

export interface ProgressChipProps {
  chapterLabel: string | null;
  fraction: number;
}

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

const SEPARATOR = ' · ';

export function ProgressChip({ chapterLabel, fraction }: ProgressChipProps): ReactElement {
  const percent = Math.round(clampFraction(fraction) * 100);
  const trimmedChapter = chapterLabel?.trim() ?? '';
  const text = EPUB_LABELS.progressChip(trimmedChapter.length > 0 ? trimmedChapter : null, percent);
  const splitIndex = trimmedChapter.length > 0 ? text.lastIndexOf(SEPARATOR) : -1;
  const hasChapter = splitIndex >= 0;
  const chapterText = hasChapter ? text.slice(0, splitIndex) : null;
  const percentText = hasChapter ? text.slice(splitIndex + SEPARATOR.length) : text;

  return (
    <div
      className={styles.chip}
      aria-label={EPUB_LABELS.progress}
      onClick={(event) => event.stopPropagation()}
    >
      {chapterText !== null ? (
        <>
          <span className={styles.chapter}>{chapterText}</span>
          <span className={styles.separator} aria-hidden="true">
            {SEPARATOR}
          </span>
        </>
      ) : null}
      <span className={styles.percent}>{percentText}</span>
    </div>
  );
}
