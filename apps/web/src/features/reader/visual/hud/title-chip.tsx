import type { ReactElement } from 'react';
import { IconBook } from '../../../../ui';
import styles from './title-chip.module.css';

export interface TitleChipProps {
  title: string;
}

export function TitleChip({ title }: TitleChipProps): ReactElement {
  return (
    <div className={styles.chip} onClick={(event) => event.stopPropagation()}>
      <span className={styles.icon}>
        <IconBook size={17} />
      </span>
      <span className={styles.title}>{title}</span>
    </div>
  );
}
