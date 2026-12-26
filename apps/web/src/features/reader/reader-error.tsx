/** The reader error table of spec 12: one failed page, or a file that cannot be read. */
import type { KeyboardEvent, ReactElement, ReactNode, SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { workPath } from '../../app/routes';
import { FEEDBACK_LABELS, READER_ERROR_LABELS } from '../../constants/labels';
import { Button, IconAlert, IconImage, IconLibrary, IconLock } from '../../ui';
import styles from './reader-error.module.css';

interface CardProps {
  icon: (props: { size: number }) => ReactElement;
  title: string;
  hint: string;
  heading: 'h1' | 'h2';
  children: ReactNode;
}

function Card({ icon: Icon, title, hint, heading: Heading, children }: CardProps): ReactElement {
  return (
    <div className={styles.card}>
      <span className={styles.icon} aria-hidden="true">
        <Icon size={28} />
      </span>
      <Heading className={styles.title}>{title}</Heading>
      <p className={styles.hint}>{hint}</p>
      {children}
    </div>
  );
}

const stop = (event: SyntheticEvent): void => event.stopPropagation();

/** Space and Enter belong to the focused button, not to the reader's page turning. */
function stopActivationKeys(event: KeyboardEvent): void {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
}

export interface PageFailedProps {
  /** 1-based. */
  pageNumber: number;
  onRetry(): void;
  onSkip(): void;
  className?: string;
}

/** One page that did not open: the rest of the reader keeps working. */
export function PageFailed({
  pageNumber,
  onRetry,
  onSkip,
  className,
}: PageFailedProps): ReactElement {
  return (
    <div className={className ? `${styles.page} ${className}` : styles.page}>
      <Card
        icon={IconImage}
        heading="h2"
        title={READER_ERROR_LABELS.pageTitle(pageNumber)}
        hint={READER_ERROR_LABELS.pageHint}
      >
        {/* A press on the buttons must not also turn the page or toggle the HUD. */}
        <div
          className={styles.actions}
          onClick={stop}
          onPointerDown={stop}
          onPointerUp={stop}
          onKeyDown={stopActivationKeys}
        >
          <Button variant="primary" onClick={onRetry}>
            {FEEDBACK_LABELS.retry}
          </Button>
          <Button onClick={onSkip}>{READER_ERROR_LABELS.skipPage}</Button>
        </div>
      </Card>
    </div>
  );
}

export function BackToWorkLink({
  workId,
  primary = false,
}: {
  workId: string;
  primary?: boolean;
}): ReactElement {
  return (
    <Link to={workPath(workId)} className={primary ? styles.linkPrimary : styles.linkSecondary}>
      {READER_ERROR_LABELS.backToWork}
    </Link>
  );
}

const SCREENS = {
  missing: {
    icon: IconLibrary,
    title: READER_ERROR_LABELS.missingTitle,
    hint: READER_ERROR_LABELS.missingHint,
  },
  password: {
    icon: IconLock,
    title: READER_ERROR_LABELS.passwordTitle,
    hint: READER_ERROR_LABELS.passwordHint,
  },
  corrupt: {
    icon: IconAlert,
    title: READER_ERROR_LABELS.corruptTitle,
    hint: READER_ERROR_LABELS.corruptHint,
  },
} as const;

/** The color tokens that stay readable over a reader background. */
export type ReaderTheme = 'matte' | 'oled' | 'light' | undefined;

export interface ReaderErrorScreenProps {
  kind: keyof typeof SCREENS;
  /** The buttons, emphasis first. */
  actions: ReactNode;
  /** The background of the reader that could not open. */
  className?: string;
  theme?: ReaderTheme;
  backgroundColor?: string;
  background?: string;
  children?: ReactNode;
}

/** The whole file cannot be read. */
export function ReaderErrorScreen({
  kind,
  actions,
  className,
  theme,
  backgroundColor,
  background,
  children,
}: ReaderErrorScreenProps): ReactElement {
  const { icon, title, hint } = SCREENS[kind];
  return (
    <div
      className={className ? `${styles.screen} ${className}` : styles.screen}
      data-theme={theme}
      data-background={background}
      style={backgroundColor ? { backgroundColor } : undefined}
    >
      <Card icon={icon} heading="h1" title={title} hint={hint}>
        <div className={styles.actions}>{actions}</div>
        {children}
      </Card>
    </div>
  );
}

/** "Tentar de novo" · "Voltar para a obra", for a corrupt or empty file. */
export function RetryActions({
  workId,
  onRetry,
}: {
  workId: string;
  onRetry(): void;
}): ReactElement {
  return (
    <>
      <Button variant="primary" onClick={onRetry}>
        {FEEDBACK_LABELS.retry}
      </Button>
      <BackToWorkLink workId={workId} />
    </>
  );
}
