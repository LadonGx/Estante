import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { WORK_LABELS } from '../../constants/labels';
import styles from './synopsis-card.module.css';

export interface SynopsisCardProps {
  description: string | null;
}

export function SynopsisCard({ description }: SynopsisCardProps): ReactElement | null {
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
    return null;
  }

  const showToggle = expanded || overflows;

  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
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
