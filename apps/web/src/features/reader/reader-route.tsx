import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useParams } from 'react-router';
import { ROUTES } from '../../app/routes';
import { READER_LABELS } from '../../constants/labels';
import { useReaderSession, type ReaderSession } from '../../data/repos';
import { EmptyState, IconBook, useDelayedLoading } from '../../ui';
import { EpubReader } from './epub/epub-reader';
import { MissingFileScreen, useReimportState } from './missing-file-screen';
import { backdropOf } from './reader-backdrop';
import { ReaderLoading, useShapeHold } from './reader-loading';
import styles from './reader-route.module.css';
import { ReaderShellContext, type ReaderShell } from './reader-shell';
import { VisualReader } from './visual/visual-reader';

/** What every reader engine receives (07 cbz, 08 epub, 09 pdf). */
export interface ReaderEngineProps {
  session: ReaderSession;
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
      return <VisualReader session={session} />;
    case 'epub':
      return <EpubReader session={session} />;
    case 'pdf':
      return (
        // The loading screen of the route is already up: the chunk adds no wait of its own.
        <Suspense fallback={null}>
          <PdfReader session={session} />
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
  const found = useReaderSession(workFileId ?? '');
  const fileId = found?.file.id ?? workFileId ?? '';
  const reimport = useReimportState(fileId);
  const [attempt, setAttempt] = useState(0);

  // A finished re-import wrote new bytes: open with what it wrote, even before the query says so.
  const written = reimport.written;
  const session = useMemo(
    () => (found && written ? { ...found, file: { ...found.file, ...written } } : found),
    [found, written],
  );

  // A new key mounts the reader again: another file, "Tentar de novo" or a finished re-import.
  const engineKey = session ? `${session.file.id}:${attempt}:${reimport.version}` : null;

  // Coming back to a file that is being imported again: nothing opens it in the middle of a write.
  const [held, setHeld] = useState({ key: engineKey, running: reimport.running });
  if (held.key !== engineKey) setHeld({ key: engineKey, running: reimport.running });
  const waitingForImport = held.running && reimport.running;

  const [settledKey, setSettledKey] = useState<string | null>(null);
  const loading =
    session === undefined || (session !== null && !waitingForImport && settledKey !== engineKey);
  const delayed = useDelayedLoading(loading);
  // The one delay is above; this only keeps a shape that appeared late from flashing.
  const holdingShape = useShapeHold(delayed && Boolean(session));
  const show = delayed || holdingShape;

  const settled = useCallback(() => setSettledKey(engineKey), [engineKey]);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);
  const shell = useMemo<ReaderShell>(() => ({ settled, retry }), [settled, retry]);

  if (session === null) return <NotFoundStage />;

  const covered = loading || show;
  return (
    <ReaderShellContext.Provider value={shell}>
      {session === undefined ? null : waitingForImport ? (
        <MissingFileScreen file={session.file} workId={session.work.id} {...backdropOf(session)} />
      ) : (
        <div key={engineKey} inert={covered}>
          <ReaderEngine session={session} />
        </div>
      )}
      {covered ? <ReaderLoading session={session} show={show} /> : null}
    </ReaderShellContext.Provider>
  );
}
