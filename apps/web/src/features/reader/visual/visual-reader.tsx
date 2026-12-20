import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router';
import { DEFAULT_READER_SETTINGS, effectiveDirection } from '@estante/shared';
import { workPath } from '../../../app/routes';
import { READER_LABELS } from '../../../constants/labels';
import type { ReaderSession } from '../../../data/repos';
import { EmptyState, IconBook } from '../../../ui';
import buttonStyles from '../../../ui/button.module.css';
import type { ReaderEngineProps } from '../reader-route';
import { EndOfFileCard } from './end-of-file-card';
import { ReaderHud } from './hud/reader-hud';
import { mapKey } from './input-map';
import { LongStripView } from './long-strip-view';
import { SinglePageView } from './single-page-view';
import type {
  LongStripHandle,
  PageSource,
  ReaderAction,
  ReaderDirection,
  ReaderFit,
  ReaderMode,
  ReaderPanel,
} from './types';
import { useCbzDocument } from './use-cbz-document';
import { useReadingProgress } from './use-reading-progress';
import styles from './visual-reader.module.css';

type ReaderBackground = 'default' | 'oled' | 'white';

interface VisualSettings {
  mode: ReaderMode;
  background: ReaderBackground;
  fit: ReaderFit;
}

const BACKGROUND_CLASS: Readonly<Record<ReaderBackground, string>> = {
  default: styles.bgDefault ?? '',
  oled: styles.bgOled ?? '',
  white: styles.bgWhite ?? '',
};

function rootClassName(background: ReaderBackground): string {
  return `${styles.root} ${BACKGROUND_CLASS[background]}`;
}

function clampPage(pageIndex: number, total: number): number {
  return Math.min(Math.max(pageIndex, 0), total - 1);
}

/** The saved page of the opened file (`cbz` locator only), clamped into the page list; else 0. */
function savedPageIndex(session: ReaderSession, total: number): number {
  const row = session.progress.find((progress) => progress.workFileId === session.file.id);
  const locator = row?.locator;
  return locator?.type === 'cbz' ? clampPage(locator.pageIndex, total) : 0;
}

function nextFileOf(session: ReaderSession): ReaderSession['file'] | null {
  const index = session.files.findIndex((file) => file.id === session.file.id);
  return index < 0 ? null : (session.files[index + 1] ?? null);
}

/** Fullscreen API on the document; a refusal (no user gesture, policy) is swallowed. */
function toggleDocumentFullscreen(): void {
  if (!document.fullscreenEnabled) return;
  void (async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Not allowed right now: the reader just stays as it is.
    }
  })();
}

function ErrorScreen({
  message,
  workId,
  background,
}: {
  message: string;
  workId: string;
  background: ReaderBackground;
}): ReactElement {
  return (
    <div className={`${rootClassName(background)} ${styles.centered}`} data-background={background}>
      <EmptyState
        icon={<IconBook size={28} />}
        title={message}
        action={
          <Link
            to={workPath(workId)}
            className={`${buttonStyles.button} ${buttonStyles.primary} ${buttonStyles.md}`}
          >
            {READER_LABELS.backToWork}
          </Link>
        }
      />
    </div>
  );
}

interface ReadyReaderProps {
  session: ReaderSession;
  source: PageSource;
  total: number;
  settings: VisualSettings;
  direction: ReaderDirection;
}

/** The reader once the `.cbz` is open: page state, input, HUD and the two views. */
function ReadyReader({
  session,
  source,
  total,
  settings,
  direction,
}: ReadyReaderProps): ReactElement {
  const { mode, background, fit } = settings;
  const navigate = useNavigate();
  const stripRef = useRef<LongStripHandle>(null);

  // Computed once, when the document became ready (this component mounts at that moment).
  const [pageIndex, setPageIndex] = useState(() => savedPageIndex(session, total));
  const [hudVisible, setHudVisible] = useState(true);
  const [panel, setPanel] = useState<ReaderPanel>('none');
  const [endCardOpen, setEndCardOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));

  // The end card belongs to the single-page view: leaving it closes the card.
  const [previousMode, setPreviousMode] = useState(mode);
  if (previousMode !== mode) {
    setPreviousMode(mode);
    setEndCardOpen(false);
  }

  const { report } = useReadingProgress({ workFileId: session.file.id, total });
  useEffect(() => {
    report(pageIndex);
  }, [pageIndex, report]);

  useEffect(() => {
    const sync = (): void => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const goToPage = useCallback(
    (index: number): void => {
      setEndCardOpen(false);
      setPageIndex(clampPage(index, total));
    },
    [total],
  );

  const jumpTo = (index: number): void => {
    if (mode === 'longStrip') stripRef.current?.scrollToPage(clampPage(index, total));
    else goToPage(index);
  };

  const runAction = (action: Exclude<ReaderAction, null>): void => {
    switch (action) {
      case 'files':
      case 'settings':
      case 'shortcuts':
        setPanel((current) => (current === action ? 'none' : action));
        return;
      case 'toggleHud':
        setHudVisible((visible) => !visible);
        return;
      case 'fullscreen':
        toggleDocumentFullscreen();
        return;
      case 'first':
        jumpTo(0);
        return;
      case 'last':
        jumpTo(total - 1);
        return;
      case 'next':
        if (mode !== 'single') return;
        if (pageIndex >= total - 1) setEndCardOpen(true);
        else goToPage(pageIndex + 1);
        return;
      case 'prev':
        if (mode !== 'single') return;
        if (endCardOpen) setEndCardOpen(false);
        else if (pageIndex > 0) goToPage(pageIndex - 1);
        return;
      case 'escape':
        // Closes the topmost thing: panel → end card → back to the work.
        if (panel !== 'none') setPanel('none');
        else if (mode === 'single' && endCardOpen) setEndCardOpen(false);
        else void navigate(workPath(session.work.id));
        return;
    }
  };

  // One window listener for the whole reader; it always runs the latest closure.
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useLayoutEffect(() => {
    onKeyDownRef.current = (event) => {
      // The slider and the segmented controls handle (and consume) their own arrows.
      if (event.defaultPrevented) return;
      const action = mapKey(event, { mode, direction });
      if (action === null) return;
      if (panel !== 'none' && action !== 'escape') return;
      event.preventDefault();
      runAction(action);
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const nextFile = nextFileOf(session);

  return (
    <div
      className={rootClassName(background)}
      data-background={background}
      data-testid="visual-reader"
    >
      {mode === 'single' ? (
        <>
          <SinglePageView
            source={source}
            total={total}
            pageIndex={pageIndex}
            fit={fit}
            direction={direction}
            onAction={runAction}
          />
          {endCardOpen ? (
            <div className={styles.endOverlay}>
              <EndOfFileCard nextFile={nextFile} workId={session.work.id} autoFocus />
            </div>
          ) : null}
        </>
      ) : (
        <LongStripView
          ref={stripRef}
          source={source}
          total={total}
          initialPageIndex={pageIndex}
          fit={fit}
          onPageChange={setPageIndex}
          onToggleHud={() => setHudVisible((visible) => !visible)}
          endCard={<EndOfFileCard nextFile={nextFile} workId={session.work.id} />}
        />
      )}

      {/* Outside the elements that receive page taps: HUD clicks never turn pages. */}
      <ReaderHud
        visible={hudVisible}
        session={session}
        pageIndex={pageIndex}
        total={total}
        onPageChange={jumpTo}
        panel={panel}
        onPanelChange={setPanel}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleDocumentFullscreen}
      />
    </div>
  );
}

export function VisualReader({ session }: ReaderEngineProps): ReactElement {
  const cbz = useCbzDocument(session.file);
  const settings: VisualSettings = session.readerSettings?.visual ?? DEFAULT_READER_SETTINGS.visual;
  const direction = effectiveDirection(session.readerSettings, session.work.kind);

  if (cbz.status === 'loading') {
    // A quiet stage: no spinner, the page is about to appear.
    return (
      <div
        className={rootClassName(settings.background)}
        data-background={settings.background}
        aria-busy="true"
      />
    );
  }

  if (cbz.status === 'ready' && cbz.source !== null) {
    return (
      <ReadyReader
        session={session}
        source={cbz.source}
        total={cbz.total}
        settings={settings}
        direction={direction}
      />
    );
  }

  return (
    <ErrorScreen
      message={cbz.status === 'missing' ? READER_LABELS.missingBlob : READER_LABELS.cannotOpen}
      workId={session.work.id}
      background={settings.background}
    />
  );
}
