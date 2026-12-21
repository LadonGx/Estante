import { useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { DESKTOP_QUERY, useMediaQuery } from '../../../../app/use-media-query';
import type { ReaderSession } from '../../../../data/repos';
import { FileNavigator } from '../../visual/hud/file-navigator';
import { FilesDrawer } from '../../visual/hud/files-drawer';
import { TitleChip } from '../../visual/hud/title-chip';
import type { OutlineItem, PdfPanel } from '../types';
import type { PdfZoom } from '../zoom';
import { OutlineDrawer } from './outline-drawer';
import { PageZoomChip } from './page-zoom-chip';
import { PdfShortcutsOverlay } from './pdf-shortcuts-overlay';
import { PdfToolRail } from './pdf-tool-rail';
import styles from './pdf-hud.module.css';

export interface PdfHudProps {
  visible: boolean;
  session: ReaderSession;
  pageNumber: number;
  numPages: number;
  onPageJump(pageNumber: number): void;
  zoom: PdfZoom;
  effectivePercent: number;
  onZoomIn(): void;
  onZoomOut(): void;
  onZoomReset(): void;
  /** Empty → no Sumário button. */
  outline: OutlineItem[];
  currentOutlineItem: OutlineItem | null;
  /** Entries whose destination failed to resolve: shown disabled, like `!isOutlineItemEnabled(item)`. */
  unresolvedOutline: ReadonlySet<OutlineItem>;
  onOutlineSelect(item: OutlineItem): void;
  panel: PdfPanel;
  onPanelChange(panel: PdfPanel): void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  onToggleFullscreen(): void;
}

export function PdfHud({
  visible,
  session,
  pageNumber,
  numPages,
  onPageJump,
  zoom,
  effectivePercent,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  outline,
  currentOutlineItem,
  unresolvedOutline,
  onOutlineSelect,
  panel,
  onPanelChange,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
}: PdfHudProps): ReactElement {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const chipsRef = useRef<HTMLDivElement>(null);
  const hasMultipleFiles = session.files.length >= 2;
  const hasOutline = outline.length > 0;

  // Hiding makes the chips inert: a control inside them must not keep the focus.
  useLayoutEffect(() => {
    if (visible) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && chipsRef.current?.contains(focused)) focused.blur();
  }, [visible]);

  const closePanel = (): void => onPanelChange('none');
  const chipsClassName = visible ? styles.chipsLayer : `${styles.chipsLayer} ${styles.chipsHidden}`;

  return (
    <>
      <div
        ref={chipsRef}
        className={chipsClassName}
        inert={!visible}
        aria-hidden={!visible}
        data-testid="pdf-hud-chips"
      >
        <div className={styles.topRow}>
          <div className={styles.titleSlot}>
            <TitleChip title={session.work.title} />
          </div>
          {hasMultipleFiles ? (
            <FileNavigator currentFile={session.file} files={session.files} />
          ) : null}
        </div>

        <div className={isDesktop ? styles.railRight : styles.railBottom}>
          <PdfToolRail
            workId={session.work.id}
            isDesktop={isDesktop}
            hasOutline={hasOutline}
            hasMultipleFiles={hasMultipleFiles}
            panel={panel}
            onPanelChange={onPanelChange}
            isFullscreen={isFullscreen}
            fullscreenSupported={fullscreenSupported}
            onToggleFullscreen={onToggleFullscreen}
          />
        </div>

        <div className={styles.bottomSlot}>
          <PageZoomChip
            pageNumber={pageNumber}
            numPages={numPages}
            onPageJump={onPageJump}
            zoom={zoom}
            effectivePercent={effectivePercent}
            onZoomIn={onZoomIn}
            onZoomOut={onZoomOut}
            onZoomReset={onZoomReset}
          />
        </div>
      </div>

      {panel === 'outline' && hasOutline ? (
        <OutlineDrawer
          items={outline}
          currentOutlineItem={currentOutlineItem}
          unresolvedOutline={unresolvedOutline}
          isDesktop={isDesktop}
          onOutlineSelect={onOutlineSelect}
          onClose={closePanel}
        />
      ) : null}

      {panel === 'files' && hasMultipleFiles ? (
        <FilesDrawer session={session} isDesktop={isDesktop} onClose={closePanel} />
      ) : null}

      {panel === 'shortcuts' ? <PdfShortcutsOverlay onClose={closePanel} /> : null}
    </>
  );
}
