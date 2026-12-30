import { useEffect, useRef } from 'react';
import type { ReactElement, Ref } from 'react';
import { Link } from 'react-router';
import type { WorkFile } from '@estante/shared';
import { readerPath, workPath } from '../../../app/routes';
import { READER_LABELS } from '../../../constants/labels';
import buttonStyles from '../../../ui/button.module.css';
import styles from './end-of-file-card.module.css';

export interface EndOfFileCardProps {
  nextFile: WorkFile | null;
  workId: string;
  autoFocus?: boolean;
  /** Called by a click on any of the links, before the navigation. */
  onLeave?: () => void;
}

function linkButtonClass(variant: 'primary' | 'secondary'): string {
  return [buttonStyles.button, buttonStyles[variant], buttonStyles.md, styles.link]
    .filter(Boolean)
    .join(' ');
}

export function EndOfFileCard({
  nextFile,
  workId,
  autoFocus = false,
  onLeave,
}: EndOfFileCardProps): ReactElement {
  const primaryRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (autoFocus) primaryRef.current?.focus();
  }, [autoFocus]);

  const backRef: Ref<HTMLAnchorElement> | undefined = nextFile === null ? primaryRef : undefined;

  if (nextFile === null) {
    return (
      <section className={styles.card}>
        <h2 className={styles.title}>{READER_LABELS.finishedWork}</h2>
        <div className={styles.actions}>
          <Link
            ref={backRef}
            to={workPath(workId)}
            className={linkButtonClass('primary')}
            onClick={() => onLeave?.()}
          >
            {READER_LABELS.backToWork}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card}>
      <h2 className={styles.title}>{READER_LABELS.nextUp(nextFile.label)}</h2>
      <div className={styles.actions}>
        <Link
          ref={primaryRef}
          to={readerPath(nextFile.id)}
          className={linkButtonClass('primary')}
          onClick={() => onLeave?.()}
        >
          {READER_LABELS.readNext}
        </Link>
        <Link
          to={workPath(workId)}
          className={linkButtonClass('secondary')}
          onClick={() => onLeave?.()}
        >
          {READER_LABELS.backToWork}
        </Link>
      </div>
    </section>
  );
}
