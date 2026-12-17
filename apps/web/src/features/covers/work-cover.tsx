import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useCoverUrl } from './use-cover-url';
import styles from './work-cover.module.css';

export type WorkCoverSize = 'sm' | 'md' | 'lg';

export interface WorkCoverProps {
  coverKey: string | null;
  title: string;
  size?: WorkCoverSize;
  className?: string;
}

const VIEWPORT_ROOT_MARGIN = '100% 0px';

export function getTitleInitials(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter((word) => word.length > 0);

  if (words.length === 0) return '';

  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase('pt-BR');
}

export function WorkCover({
  coverKey,
  title,
  size = 'md',
  className,
}: WorkCoverProps): ReactElement {
  const frameRef = useRef<HTMLDivElement>(null);
  const supportsObserver = typeof IntersectionObserver !== 'undefined';
  const [hasIntersected, setHasIntersected] = useState(!supportsObserver);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!coverKey || !supportsObserver || hasIntersected) return;
    const node = frameRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasIntersected(true);
          observer.disconnect();
        }
      },
      { rootMargin: VIEWPORT_ROOT_MARGIN },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [coverKey, supportsObserver, hasIntersected]);

  const url = useCoverUrl(coverKey, !supportsObserver || hasIntersected);
  const showImage = url !== null && failedUrl !== url;
  const frameClasses = [styles.frame, className].filter(Boolean).join(' ');

  return (
    <div ref={frameRef} className={frameClasses}>
      {showImage ? (
        <img
          src={url}
          decoding="async"
          alt=""
          className={styles.image}
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <div className={`${styles.placeholder} ${styles[size]}`} aria-hidden="true">
          {getTitleInitials(title)}
        </div>
      )}
    </div>
  );
}
