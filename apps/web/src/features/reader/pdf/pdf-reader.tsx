import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { Link, useNavigate } from 'react-router';
import { workPath } from '../../../app/routes';
import { PDF_LABELS, READER_LABELS } from '../../../constants/labels';
import type { ReaderSession } from '../../../data/repos';
import { EmptyState, IconBook } from '../../../ui';
import buttonStyles from '../../../ui/button.module.css';
import { ExternalLinkDialog } from '../epub/hud/external-link-dialog';
import type { ReaderEngineProps } from '../reader-route';
import { EndOfFileCard } from '../visual/end-of-file-card';
import { PdfHud } from './hud/pdf-hud';
import { hasTextSelection, isInteractiveTarget, mapPdfKey } from './input-handler';
import { usePdfDocument, type PdfDocumentState } from './open-document';
import { normalizeOutline, resolveOutlineTarget } from './outline';
import { PdfPageView } from './pdf-page-view';
import { PdfVirtualList } from './pdf-virtual-list';
import type { PdfPageSlot, PdfVirtualListHandle } from './pdf-virtual-list';
import type { OutlineItem, PdfAction, PdfPanel } from './types';
import { savedPdfPage, usePdfProgress } from './use-pdf-progress';
import { FIT_WIDTH, zoomIn, zoomOut } from './zoom';
import type { PdfZoom } from './zoom';
import styles from './pdf-reader.module.css';

/** The loading text only shows after this delay: no flash on fast opens (same as the route). */
const LOADING_TEXT_DELAY_MS = 300;

type ReadyDocument = Extract<PdfDocumentState, { status: 'ready' }>;

const PANEL_OF_ACTION: Partial<Record<PdfAction, Exclude<PdfPanel, 'none'>>> = {
  outline: 'outline',
  files: 'files',
  shortcuts: 'shortcuts',
};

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

function ErrorScreen({ message, workId }: { message: string; workId: string }): ReactElement {
  return (
    <div className={styles.errorRoot}>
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

function LoadingStage(): ReactElement {
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowText(true), LOADING_TEXT_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={styles.loadingStage} aria-busy="true">
      {showText ? <p className={styles.loading}>{READER_LABELS.loading}</p> : null}
    </div>
  );
}

/**
 * The outline entry that marks "where the reader is": among the entries already resolved (a
 * destination is only resolved on click, never up front), the one with the greatest page that is
 * not after the current page. `null` while none is known. Ties keep the entry resolved first.
 */
function pickCurrentOutlineItem(
  resolved: ReadonlyMap<OutlineItem, number>,
  currentPage: number,
): OutlineItem | null {
  let best: OutlineItem | null = null;
  let bestPage = 0;
  for (const [item, pageNumber] of resolved) {
    if (pageNumber <= currentPage && pageNumber > bestPage) {
      best = item;
      bestPage = pageNumber;
    }
  }
  return best;
}

interface ReadyReaderProps {
  session: ReaderSession;
  opened: ReadyDocument;
}

/** The reader once the PDF is open: zoom, page, outline, progress, input and HUD. */
function ReadyReader({ session, opened }: ReadyReaderProps): ReactElement {
  const { pdf, numPages, initialPageNumber, initialPageSize, getPage } = opened;
  const navigate = useNavigate();
  const workId = session.work.id;
  const listRef = useRef<PdfVirtualListHandle>(null);
  const outlineRequestRef = useRef(0);

  const [zoom, setZoom] = useState<PdfZoom>(FIT_WIDTH);
  const [effectivePercentValue, setEffectivePercentValue] = useState(100);
  const [currentPage, setCurrentPage] = useState(initialPageNumber);
  const [jumpDone, setJumpDone] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [panel, setPanel] = useState<PdfPanel>('none');
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [resolvedOutline, setResolvedOutline] = useState<ReadonlyMap<OutlineItem, number>>(
    () => new Map(),
  );
  const [unresolvedOutline, setUnresolvedOutline] = useState<ReadonlySet<OutlineItem>>(
    () => new Set(),
  );

  // Nothing is saved before the initial jump has settled: the mount never overwrites the saved page.
  usePdfProgress({
    workFileId: session.file.id,
    numPages,
    pageNumber: currentPage,
    ready: jumpDone,
  });

  const nextFile = nextFileOf(session);
  const hasMultipleFiles = session.files.length >= 2;
  const fullscreenSupported = Boolean(document.fullscreenEnabled);

  // The outline is read once, after opening; any failure just means "no outline".
  useEffect(() => {
    let cancelled = false;
    const publish = (items: OutlineItem[]): void => {
      if (!cancelled) setOutline(items);
    };
    pdf.getOutline().then(
      (raw: unknown) => publish(normalizeOutline(raw)),
      () => publish([]),
    );
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  // Unmounting invalidates any outline destination still being resolved.
  useEffect(() => {
    const requests = outlineRequestRef;
    return () => {
      requests.current += 1;
    };
  }, []);

  useEffect(() => {
    const sync = (): void => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const currentOutlineItem = useMemo(
    () => pickCurrentOutlineItem(resolvedOutline, currentPage),
    [resolvedOutline, currentPage],
  );

  const scrollToPage = useCallback((pageNumber: number): void => {
    listRef.current?.scrollToPage(pageNumber);
  }, []);

  const handleInitialJumpDone = useCallback((): void => setJumpDone(true), []);

  const renderPage = useCallback(
    (slot: PdfPageSlot): ReactElement => (
      <PdfPageView key={slot.pageNumber} {...slot} numPages={numPages} getPage={getPage} />
    ),
    [numPages, getPage],
  );

  const handleZoomIn = (): void => setZoom(zoomIn(zoom, effectivePercentValue));
  const handleZoomOut = (): void => setZoom(zoomOut(zoom, effectivePercentValue));
  const handleZoomReset = (): void => setZoom(FIT_WIDTH);

  const selectOutlineItem = async (item: OutlineItem): Promise<void> => {
    // Only the latest click may act: a slower, earlier destination must not override it.
    const requestId = ++outlineRequestRef.current;
    const target = await resolveOutlineTarget(pdf, item);
    if (requestId !== outlineRequestRef.current) return;
    if (target === null) {
      setUnresolvedOutline((current) => new Set(current).add(item));
      return;
    }
    if (target.type === 'url') {
      setPendingHref(target.href);
      return;
    }
    scrollToPage(target.pageNumber);
    setPanel('none');
    setResolvedOutline((current) => new Map(current).set(item, target.pageNumber));
  };

  const confirmExternalLink = (): void => {
    if (pendingHref !== null) window.open(pendingHref, '_blank', 'noopener,noreferrer');
    setPendingHref(null);
  };

  const runAction = (action: PdfAction): void => {
    const panelOfAction = PANEL_OF_ACTION[action];
    if (panelOfAction !== undefined) {
      if (panelOfAction === 'outline' && outline.length === 0) return;
      if (panelOfAction === 'files' && !hasMultipleFiles) return;
      setPanel((current) => (current === panelOfAction ? 'none' : panelOfAction));
      return;
    }

    switch (action) {
      case 'previousPage':
        scrollToPage(Math.max(1, currentPage - 1));
        return;
      case 'nextPage':
        scrollToPage(Math.min(numPages, currentPage + 1));
        return;
      case 'firstPage':
        scrollToPage(1);
        return;
      case 'lastPage':
        scrollToPage(numPages);
        return;
      case 'zoomIn':
        handleZoomIn();
        return;
      case 'zoomOut':
        handleZoomOut();
        return;
      case 'zoomReset':
        handleZoomReset();
        return;
      case 'toggleHud':
        setHudVisible((visible) => !visible);
        return;
      case 'fullscreen':
        if (fullscreenSupported) toggleDocumentFullscreen();
        return;
      case 'escape':
        // Closes the topmost thing: link dialog → open panel → back to the work.
        if (pendingHref !== null) setPendingHref(null);
        else if (panel !== 'none') setPanel('none');
        else void navigate(workPath(workId));
        return;
    }
  };

  // One window listener, attached once, that always runs the latest closure.
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useLayoutEffect(() => {
    onKeyDownRef.current = (event) => {
      // The dialog and the form controls (the page input) handle and consume their own keys.
      if (event.defaultPrevented) return;
      const action = mapPdfKey(event);
      if (action === null) return;
      // The link dialog is modal: only Esc reaches the reader while it is open.
      if (pendingHref !== null && action !== 'escape') return;
      event.preventDefault();
      runAction(action);
    };
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // Selecting or copying text, or pressing a control, must never toggle the HUD.
  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (isInteractiveTarget(event.target)) return;
    if (hasTextSelection(window.getSelection())) return;
    setHudVisible((visible) => !visible);
  };

  return (
    <div className={styles.root} data-testid="pdf-reader">
      <div className={styles.stage} onClick={handleStageClick}>
        <PdfVirtualList
          ref={listRef}
          numPages={numPages}
          initialPageNumber={initialPageNumber}
          initialPageSize={initialPageSize}
          zoom={zoom}
          renderPage={renderPage}
          endCard={<EndOfFileCard nextFile={nextFile} workId={workId} autoFocus={false} />}
          onInitialJumpDone={handleInitialJumpDone}
          onCurrentPageChange={setCurrentPage}
          onEffectivePercentChange={setEffectivePercentValue}
        />
      </div>

      {/* Outside the stage: HUD clicks never toggle the HUD. */}
      <PdfHud
        visible={hudVisible}
        session={session}
        pageNumber={currentPage}
        numPages={numPages}
        onPageJump={scrollToPage}
        zoom={zoom}
        effectivePercent={effectivePercentValue}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomReset={handleZoomReset}
        outline={outline}
        currentOutlineItem={currentOutlineItem}
        unresolvedOutline={unresolvedOutline}
        onOutlineSelect={(item) => void selectOutlineItem(item)}
        panel={panel}
        onPanelChange={setPanel}
        isFullscreen={isFullscreen}
        fullscreenSupported={fullscreenSupported}
        onToggleFullscreen={toggleDocumentFullscreen}
      />

      <ExternalLinkDialog
        href={pendingHref}
        onConfirm={confirmExternalLink}
        onCancel={() => setPendingHref(null)}
      />
    </div>
  );
}

export function PdfReader({ session }: ReaderEngineProps): ReactElement {
  const row = session.progress.find((progress) => progress.workFileId === session.file.id);
  const state = usePdfDocument(session.file, savedPdfPage(row?.locator));
  const workId = session.work.id;

  switch (state.status) {
    case 'loading':
      return <LoadingStage />;
    case 'missing':
      return <ErrorScreen message={READER_LABELS.missingBlob} workId={workId} />;
    case 'password':
      return <ErrorScreen message={PDF_LABELS.passwordProtected} workId={workId} />;
    case 'corrupt':
      return <ErrorScreen message={READER_LABELS.cannotOpen} workId={workId} />;
    case 'ready':
      return <ReadyReader session={session} opened={state} />;
  }
}
