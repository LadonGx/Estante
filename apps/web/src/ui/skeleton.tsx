import { useEffect, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import styles from './skeleton.module.css';

/** Long enough for the empty status to reach the accessibility tree before it gets its text. */
const ANNOUNCE_DELAY_MS = 100;

export interface SkeletonProps {
  width?: CSSProperties['width'];
  height?: CSSProperties['height'];
  radius?: CSSProperties['borderRadius'];
  className?: string;
  style?: CSSProperties;
}

/** One placeholder block. Decorative: the screen is announced by `SkeletonScreen`. */
export function Skeleton({ width, height, radius, className, style }: SkeletonProps): ReactElement {
  return (
    <span
      className={[styles.skeleton, className].filter(Boolean).join(' ')}
      style={{ width, height, borderRadius: radius, ...style }}
      aria-hidden="true"
    />
  );
}

export interface SkeletonScreenProps {
  /** What is loading, e.g. "Carregando a Biblioteca". */
  label: string;
  className?: string;
  children?: ReactNode;
}

/** Busy container of a loading screen. The label reaches the status shortly after mounting. */
export function SkeletonScreen({ label, className, children }: SkeletonScreenProps): ReactElement {
  const [announced, setAnnounced] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setAnnounced(label), ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [label]);

  return (
    <div className={className} aria-busy="true">
      <span role="status" className="visually-hidden">
        {announced}
      </span>
      {children}
    </div>
  );
}
