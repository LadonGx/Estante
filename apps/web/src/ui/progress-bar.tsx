import type { ReactElement } from 'react';
import styles from './progress-bar.module.css';

export interface ProgressBarProps {
  value: number;
  label: string;
}

export function ProgressBar({ value, label }: ProgressBarProps): ReactElement {
  const safeValue = Number.isFinite(value) ? value : 0;
  const clamped = Math.min(1, Math.max(0, safeValue));
  const percent = Math.round(clamped * 100);

  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className={styles.fill} style={{ width: `${percent}%` }} />
    </div>
  );
}
