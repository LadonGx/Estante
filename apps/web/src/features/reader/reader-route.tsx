import { Suspense, lazy, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useParams } from 'react-router';
import { ROUTES } from '../../app/routes';
import { READER_LABELS } from '../../constants/labels';
import { useReaderSession, type ReaderSession } from '../../data/repos';
import { EmptyState, IconBook } from '../../ui';
import { EpubReader } from './epub/epub-reader';
import styles from './reader-route.module.css';
import { VisualReader } from './visual/visual-reader';

/** What every reader engine receives (07 cbz, 08 epub, 09 pdf). */
export interface ReaderEngineProps {
  session: ReaderSession;
}

/** The loading text only shows if the session takes longer than this: no flash on fast opens. */
const LOADING_TEXT_DELAY_MS = 300;

function LoadingStage(): ReactElement {
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowText(true), LOADING_TEXT_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={styles.stage} aria-busy="true">
      {showText ? <p className={styles.loading}>{READER_LABELS.loading}</p> : null}
    </div>
  );
}

function NotFoundStage(): ReactElement {
  return (
    <div className={styles.stage}>
      <EmptyState
        icon={<IconBook size={28} />}
        title={READER_LABELS.notFound}
        action={
          <Link to={ROUTES.library} className={styles.linkButton}>
            {READER_LABELS.backToLibrary}
          </Link>
        }
      />
    </div>
  );
}

// Lazy: PDF.js must not be part of the initial bundle (it is only needed to read a PDF).
const PdfReader = lazy(() => import('./pdf/pdf-reader').then((m) => ({ default: m.PdfReader })));

function ReaderEngine({ session }: ReaderEngineProps): ReactElement {
  switch (session.file.format) {
    case 'cbz':
      return <VisualReader session={session} key={session.file.id} />;
    case 'epub':
      return <EpubReader session={session} key={session.file.id} />;
    case 'pdf':
      return (
        <Suspense fallback={<LoadingStage />}>
          <PdfReader session={session} key={session.file.id} />
        </Suspense>
      );
  }
}

/**
 * `/ler/:workFileId`: the single owner of loading, not-found and dispatch for every reader.
 * 08 and 09 only replace their own `case` in `ReaderEngine`.
 */
export function ReaderRoute(): ReactElement {
  const { workFileId } = useParams<{ workFileId: string }>();
  const session = useReaderSession(workFileId ?? '');

  if (session === undefined) return <LoadingStage />;
  if (session === null) return <NotFoundStage />;
  return <ReaderEngine session={session} />;
}
