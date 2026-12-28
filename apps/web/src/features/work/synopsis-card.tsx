import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, Ref } from 'react';
import type { WorkKind } from '@estante/shared';
import { WORK_LABELS } from '../../constants/labels';
import { Button } from '../../ui';
import styles from './synopsis-card.module.css';

export interface SynopsisCardProps {
  description: string | null;
  kind?: WorkKind;
  busy?: boolean;
  onSearchMetadata?: () => void;
  onFillByHand?: () => void;
  /** The synopsis, which takes the focus when it replaces the notice. */
  synopsisRef?: Ref<HTMLElement>;
}

export function SynopsisCard({
  description,
  kind,
  busy = false,
  onSearchMetadata,
  onFillByHand,
  synopsisRef,
}: SynopsisCardProps): ReactElement | null {
  const trimmed = description?.trim() ?? '';
  const headingId = useId();
  const textId = useId();
  const textRef = useRef<HTMLParagraphElement>(null);

  const [prevText, setPrevText] = useState(trimmed);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  if (trimmed !== prevText) {
    setPrevText(trimmed);
    setExpanded(false);
    setOverflows(false);
  }

  useEffect(() => {
    if (trimmed.length === 0 || expanded) return;
    const element = textRef.current;
    if (!element) return;

    const measure = (): void => {
      setOverflows(element.scrollHeight > element.clientHeight);
    };

    const frameId = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(element);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [trimmed, expanded]);

  if (trimmed.length === 0) {
    if (kind !== 'manga' && kind !== 'comic') {
      return null;
    }

    return (
      <section className={styles.notice} aria-labelledby={headingId}>
        <div className={styles.noticeCopy}>
          <h2 id={headingId} className={styles.noticeTitle}>
            {WORK_LABELS.noSynopsisTitle}
          </h2>
          <p className={styles.noticeHint}>{WORK_LABELS.noSynopsisHint}</p>
        </div>

        <div className={styles.noticeActions}>
          <Button
            variant="secondary"
            className={styles.noticeButton}
            onClick={onSearchMetadata}
            disabled={busy}
          >
            {WORK_LABELS.searchMetadata}
          </Button>
          {kind === 'comic' && onFillByHand !== undefined ? (
            <Button
              variant="ghost"
              className={styles.noticeButton}
              onClick={onFillByHand}
              disabled={busy}
            >
              {WORK_LABELS.fillByHand}
            </Button>
          ) : null}
        </div>
      </section>
    );
  }

  const showToggle = expanded || overflows;

  return (
    <section
      ref={synopsisRef}
      tabIndex={-1}
      className={styles.synopsis}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="visually-hidden">
        {WORK_LABELS.synopsis}
      </h2>
      <p
        ref={textRef}
        id={textId}
        className={expanded ? styles.text : `${styles.text} ${styles.clamped}`}
      >
        {trimmed}
      </p>
      {showToggle ? (
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={expanded}
          aria-controls={textId}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? WORK_LABELS.showLess : WORK_LABELS.showMore}
        </button>
      ) : null}
    </section>
  );
}
