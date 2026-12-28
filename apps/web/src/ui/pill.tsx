import type { ReactElement, ReactNode } from 'react';
import styles from './pill.module.css';

export type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface PillProps {
  children: ReactNode;
  tone?: PillTone;
  className?: string;
}

export function Pill({ children, tone = 'neutral', className }: PillProps): ReactElement {
  const classes = [styles.pill, styles[tone], className].filter(Boolean).join(' ');

  return <span className={classes}>{children}</span>;
}
