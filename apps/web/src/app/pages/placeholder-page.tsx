import type { ReactElement, ReactNode } from 'react';
import styles from './placeholder-page.module.css';

interface PlaceholderPageProps {
  title: string;
  description: string;
  children?: ReactNode;
}

export function PlaceholderPage({
  title,
  description,
  children,
}: PlaceholderPageProps): ReactElement {
  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.description}>{description}</p>
      {children}
    </section>
  );
}
