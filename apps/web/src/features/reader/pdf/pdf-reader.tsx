import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { workPath } from '../../../app/routes';
import { PDF_READER_SHORTCUTS, READER_CONTROLS_LABELS } from '../../../constants/labels';
import type { ReaderSession } from '../../../data/repos';
import { isFullscreenEscape } from '../../../ui';
import { ExternalLinkDialog } from '../epub/hud/external-link-dialog';
import { MissingFileScreen } from '../missing-file-screen';
import { backdropOf } from '../reader-backdrop';
import { BackToWorkLink, ReaderErrorScreen, RetryActions } from '../reader-error';
import type { ReaderEngineProps } from '../reader-route';
import { useReaderSettled, useReaderShell } from '../reader-shell';
import { toggleDocumentFullscreen, useIsFullscreen } from '../shared/fullscreen';
import { guardPanelScrollKey } from '../shared/panel-keys';
import { ReaderProgressBar } from '../shared/progress-bar';
import { ReaderChaptersPanel } from '../shared/reader-chapters-panel';
import { ReaderContentsPanel } from '../shared/reader-contents-panel';
import { ReaderControlsFrame } from '../shared/reader-controls-frame';
import { ReaderShortcutsDialog } from '../shared/reader-shortcuts-dialog';
import { ReaderToolRail, type ReaderControlsPanel } from '../shared/reader-tool-rail';
import { ReaderTopBar, ReaderTopStepper } from '../shared/reader-top-bar';
import { readerLabelInsets, useReaderFrame } from '../shared/use-reader-frame';
import { EndOfFileCard } from '../visual/end-of-file-card';
import { toContents } from './contents-nodes';
import { PdfPageField } from './hud/pdf-page-field';
import { PdfZoomGroup } from './hud/pdf-zoom-group';
import { hasTextSelection, isInteractiveTarget, mapPdfKey } from './input-handler';
import { usePdfDocument, type PdfDocumentState } from './open-document';
import { normalizeOutline, resolveOutlineTarget } from './outline';
import { PdfPageView } from './pdf-page-view';
import { PdfVirtualList } from './pdf-virtual-list';
import type { PdfPageSlot, PdfVirtualListHandle } from './pdf-virtual-list';
import type { OutlineItem, PdfAction } from './types';
import { savedPdfPage, usePdfProgress } from './use-pdf-progress';
import { DEFAULT_ZOOM, zoomIn, zoomOut } from './zoom';
import type { PdfZoom } from './zoom';
import styles from './pdf-reader.module.css';

type ReadyDocument = Extract<PdfDocumentState, { status: 'ready' }>;
type Panel = Exclude<ReaderControlsPanel, 'none' | 'settings'>;

const PANEL_OF_ACTION: Partial<Record<PdfAction, Panel>> = {
  outline: 'contents',
  files: 'files',
  shortcuts: 'shortcuts',
};

/** Held down, these would flicker; the pages and the zoom may repeat. */
const NON_REPEAT_ACTIONS = new Set<PdfAction>([
  'outline',
  'files',
  'shortcuts',
  'toggleHud',
  'fullscreen',
  'escape',
]);

function nextFileOf(session: ReaderSession): ReaderSession['file'] | null {
  const index = session.files.findIndex((file) => file.id === session.file.id);
  return index < 0 ? null : (session.files[index + 1] ?? null);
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

/** The reader once the PDF is open: zoom, page, outline, progress, input and controls. */
function ReadyReader({ session, opened }: ReadyReaderProps): ReactElement {
  const { pdf, numPages, initialPageNumber, initialPageSize, getPage } = opened;
  const navigate = useNavigate();
  const workId = session.work.id;
  const listRef = useRef<PdfVirtualListHandle>(null);
  const outlineRequestRef = useRef(0);

  const [zoom, setZoom] = useState<PdfZoom>(DEFAULT_ZOOM);
  /** The page on screen, for the controls. A correction may change it. */
  const [currentPage, setCurrentPage] = useState(initialPageNumber);
  /** The page the person read: the only one that is saved. */
  const [readPage, setReadPage] = useState(initialPageNumber);
  const [jumpDone, setJumpDone] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [panel, setPanel] = useState<ReaderControlsPanel>('none');
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const isFullscreen = useIsFullscreen();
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
    pageNumber: readPage,
    ready: jumpDone,
  });

  const nextFile = nextFileOf(session);
  const hasMultipleFiles = session.files.length >= 2;
  const hasOutline = outline.length > 0;
  const canFullscreen = Boolean(document.fullscreenEnabled);

  const { layout, barPosition, railSide, drawerWidth } = useReaderFrame({
    ownBar: null,
    panelInDrawer: panel === 'contents' || panel === 'files',
  });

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

  const contents = useMemo(
    () => toContents(outline, unresolvedOutline),
    [outline, unresolvedOutline],
  );
  const currentEntry = useMemo(
    () => pickCurrentOutlineItem(resolvedOutline, currentPage),
    [resolvedOutline, currentPage],
  );

  /** Read without waiting for a render, so that fast presses count from the page asked for. */
  const currentPageRef = useRef(initialPageNumber);
  const showPage = useCallback((pageNumber: number): void => {
    currentPageRef.current = pageNumber;
    setCurrentPage(pageNumber);
  }, []);

  const scrollToPage = useCallback((pageNumber: number): void => {
    listRef.current?.scrollToPage(pageNumber);
  }, []);
  const turnPage = useCallback(
    (step: 1 | -1): void => scrollToPage(currentPageRef.current + step),
    [scrollToPage],
  );

  const handleInitialJumpDone = useCallback((): void => setJumpDone(true), []);

  const skipPage = useCallback(
    (pageNumber: number): void => {
      if (pageNumber < numPages) listRef.current?.scrollToPage(pageNumber + 1);
      else listRef.current?.scrollToEnd();
    },
    [numPages],
  );

  const renderPage = useCallback(
    (slot: PdfPageSlot): ReactElement => (
      <PdfPageView
        key={slot.pageNumber}
        {...slot}
        numPages={numPages}
        getPage={getPage}
        onSkip={skipPage}
      />
    ),
    [numPages, getPage, skipPage],
  );

  const handleZoomIn = (): void => setZoom(zoomIn);
  const handleZoomOut = (): void => setZoom(zoomOut);
  const handleZoomReset = (): void => setZoom(DEFAULT_ZOOM);

  const togglePanel = (target: Exclude<ReaderControlsPanel, 'none'>): void => {
    if (target === 'contents' && !hasOutline) return;
    if (target === 'files' && !hasMultipleFiles) return;
    setPanel((current) => (current === target ? 'none' : target));
  };
  const closePanel = useCallback((): void => setPanel('none'), []);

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

  /**
   * The contents panel asks to close right after a choice. Here it closes only once the destination
   * is known to be a page: an entry that fails, or leads out, keeps it open.
   */
  const choosingRef = useRef(false);
  const chooseEntry = (id: string): void => {
    const item = contents.itemOf.get(id);
    if (item === undefined) return;
    choosingRef.current = true;
    void selectOutlineItem(item);
  };
  const closeContents = (): void => {
    if (choosingRef.current) choosingRef.current = false;
    else setPanel('none');
  };

  const confirmExternalLink = (): void => {
    if (pendingHref !== null) window.open(pendingHref, '_blank', 'noopener,noreferrer');
    setPendingHref(null);
  };

  const runAction = (action: PdfAction): void => {
    const panelOfAction = PANEL_OF_ACTION[action];
    if (panelOfAction !== undefined) {
      togglePanel(panelOfAction);
      return;
    }

    switch (action) {
      case 'previousPage':
        turnPage(-1);
        return;
      case 'nextPage':
        turnPage(1);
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
        toggleDocumentFullscreen();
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
      // The bar, open dialogs and the page field consume their own keys.
      if (event.defaultPrevented) return;
      const action = mapPdfKey(event);
      if (action === null) {
        if (panel !== 'none' || pendingHref !== null) guardPanelScrollKey(event);
        return;
      }
      // The link dialog is modal: only Esc reaches the reader while it is open, and the document
      // behind it does not scroll.
      if (pendingHref !== null && action !== 'escape') {
        guardPanelScrollKey(event);
        return;
      }
      if (event.repeat && NON_REPEAT_ACTIONS.has(action)) return;
      // Esc in full screen belongs to the browser.
      if (action === 'escape' && isFullscreenEscape()) return;
      if (panel !== 'none' && action !== 'escape' && PANEL_OF_ACTION[action] !== panel) {
        guardPanelScrollKey(event);
        return;
      }
      event.preventDefault();
      runAction(action);
    };
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  /** A selection was there when the pointer went down: that click only clears it. */
  const clearingSelectionRef = useRef(false);
  /** How the controls were before the first click of a double or triple click. */
  const visibleBeforeClicksRef = useRef(true);

  // Selecting or copying text, or pressing a control, must never toggle the controls.
  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const clearing = clearingSelectionRef.current;
    clearingSelectionRef.current = false;
    if (event.detail <= 1) visibleBeforeClicksRef.current = hudVisible;
    if (isInteractiveTarget(event.target)) return;
    if (hasTextSelection(window.getSelection())) {
      // A word taken by a double click: undo what its first click did.
      if (event.detail > 1) setHudVisible(visibleBeforeClicksRef.current);
      return;
    }
    if (clearing) return;
    setHudVisible((visible) => !visible);
  };

  const shortcuts = PDF_READER_SHORTCUTS.filter(
    (row) =>
      (hasOutline || row.action !== 'contents') && (hasMultipleFiles || row.action !== 'files'),
  );

  const zoomGroup = (
    <PdfZoomGroup
      zoom={zoom}
      onZoomIn={handleZoomIn}
      onZoomOut={handleZoomOut}
      onZoomReset={handleZoomReset}
      floating={layout !== 'phone'}
    />
  );

  const rootStyle = { '--drawer-width': `${drawerWidth}px` } as CSSProperties;

  return (
    <div className={styles.root} style={rootStyle} data-testid="pdf-reader">
      <div
        className={styles.stage}
        onPointerDown={() => {
          clearingSelectionRef.current = hasTextSelection(window.getSelection());
        }}
        onClick={handleStageClick}
      >
        <PdfVirtualList
          ref={listRef}
          numPages={numPages}
          initialPageNumber={initialPageNumber}
          initialPageSize={initialPageSize}
          zoom={zoom}
          drawerWidth={drawerWidth}
          renderPage={renderPage}
          endCard={<EndOfFileCard nextFile={nextFile} workId={workId} autoFocus={false} />}
          onInitialJumpDone={handleInitialJumpDone}
          onCurrentPageChange={showPage}
          onPageRead={setReadPage}
        />
      </div>

      {/* Outside the stage: clicks on the controls never toggle them. */}
      <ReaderControlsFrame
        visible={hudVisible}
        bar={
          barPosition !== null ? (
            <ReaderProgressBar
              position={barPosition}
              direction="ltr"
              pageIndex={currentPage - 1}
              total={numPages}
              controlsVisible={hudVisible}
              labelInsets={readerLabelInsets(layout)}
              keysOffInDrag
              onJump={(pageIndex) => scrollToPage(pageIndex + 1)}
              onShowControls={() => setHudVisible(true)}
            />
          ) : null
        }
      >
        <ReaderTopBar
          workHref={workPath(workId)}
          workTitle={session.work.title}
          layout={layout}
          barPosition={barPosition}
          trailing={
            <ReaderTopStepper
              layout={layout}
              previous={{
                label: READER_CONTROLS_LABELS.previousPage,
                disabled: currentPage <= 1,
                onPress: () => turnPage(-1),
              }}
              next={{
                label: READER_CONTROLS_LABELS.nextPage,
                disabled: currentPage >= numPages,
                onPress: () => turnPage(1),
              }}
            >
              <PdfPageField
                pageNumber={currentPage}
                numPages={numPages}
                onPageJump={scrollToPage}
              />
            </ReaderTopStepper>
          }
        />

        {barPosition !== null ? (
          <ReaderToolRail
            layout={layout}
            railSide={railSide}
            barPosition={barPosition}
            contents={hasOutline}
            files={hasMultipleFiles ? READER_CONTROLS_LABELS.files : null}
            settings={null}
            phoneMiddle={layout === 'phone' ? zoomGroup : undefined}
            activePanel={panel}
            onTogglePanel={togglePanel}
            isFullscreen={isFullscreen}
            canFullscreen={canFullscreen}
            onToggleFullscreen={toggleDocumentFullscreen}
          />
        ) : null}

        {layout !== 'phone' ? zoomGroup : null}
      </ReaderControlsFrame>

      {hasOutline ? (
        <ReaderContentsPanel
          open={panel === 'contents'}
          layout={layout}
          workTitle={session.work.title}
          nodes={contents.nodes}
          currentId={currentEntry === null ? null : (contents.idOf.get(currentEntry) ?? null)}
          onSelect={chooseEntry}
          onClose={closeContents}
        />
      ) : null}

      {hasMultipleFiles ? (
        <ReaderChaptersPanel
          open={panel === 'files'}
          layout={layout}
          noun="chapters"
          title={READER_CONTROLS_LABELS.files}
          workTitle={session.work.title}
          files={session.files}
          currentFileId={session.file.id}
          progress={session.progress}
          currentProgressText={READER_CONTROLS_LABELS.pageShort(currentPage, numPages)}
          onClose={closePanel}
        />
      ) : null}

      <ReaderShortcutsDialog open={panel === 'shortcuts'} items={shortcuts} onClose={closePanel} />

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
  const { retry } = useReaderShell();
  useReaderSettled(state.status !== 'loading');

  switch (state.status) {
    case 'loading':
      // The route's loading screen covers this.
      return <div className={styles.loadingStage} aria-busy="true" />;
    case 'missing':
      return <MissingFileScreen file={session.file} workId={workId} {...backdropOf(session)} />;
    case 'password':
      return (
        <ReaderErrorScreen
          kind="password"
          actions={<BackToWorkLink workId={workId} primary />}
          {...backdropOf(session)}
        />
      );
    case 'corrupt':
      return (
        <ReaderErrorScreen
          kind="corrupt"
          actions={<RetryActions workId={workId} onRetry={retry} />}
          {...backdropOf(session)}
        />
      );
    case 'ready':
      return <ReadyReader session={session} opened={state} />;
  }
}
