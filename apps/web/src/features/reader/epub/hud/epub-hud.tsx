import { useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { DESKTOP_QUERY, useMediaQuery } from '../../../../app/use-media-query';
import type { ReaderSession } from '../../../../data/repos';
import { FileNavigator } from '../../visual/hud/file-navigator';
import { FilesDrawer } from '../../visual/hud/files-drawer';
import { TitleChip } from '../../visual/hud/title-chip';
import type { EpubPanel, EpubTocItem } from '../types';
import { AppearanceSheet } from './appearance-sheet';
import { EpubShortcutsOverlay } from './epub-shortcuts-overlay';
import { EpubToolRail } from './epub-tool-rail';
import { ProgressChip } from './progress-chip';
import { TocDrawer } from './toc-drawer';
import styles from './epub-hud.module.css';

export interface EpubHudProps {
  visible: boolean;
  session: ReaderSession;
  toc: EpubTocItem[];
  currentTocHref: string | null;
  chapterLabel: string | null;
  fraction: number;
  isFixedLayout: boolean;
  panel: EpubPanel;
  onPanelChange(panel: EpubPanel): void;
  onTocSelect(href: string): void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  onToggleFullscreen(): void;
}

export function EpubHud({
  visible,
  session,
  toc,
  currentTocHref,
  chapterLabel,
  fraction,
  isFixedLayout,
  panel,
  onPanelChange,
  onTocSelect,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
}: EpubHudProps): ReactElement {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const chipsRef = useRef<HTMLDivElement>(null);
  const hasMultipleFiles = session.files.length >= 2;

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
        data-testid="epub-hud-chips"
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
          <EpubToolRail
            workId={session.work.id}
            isDesktop={isDesktop}
            hasMultipleFiles={hasMultipleFiles}
            isFixedLayout={isFixedLayout}
            panel={panel}
            onPanelChange={onPanelChange}
            isFullscreen={isFullscreen}
            fullscreenSupported={fullscreenSupported}
            onToggleFullscreen={onToggleFullscreen}
          />
        </div>

        <div className={styles.progressSlot}>
          <ProgressChip chapterLabel={chapterLabel} fraction={fraction} />
        </div>
      </div>

      {panel === 'toc' ? (
        <TocDrawer
          toc={toc}
          currentTocHref={currentTocHref}
          isDesktop={isDesktop}
          onSelect={onTocSelect}
          onClose={closePanel}
        />
      ) : null}

      {panel === 'files' && hasMultipleFiles ? (
        <FilesDrawer session={session} isDesktop={isDesktop} onClose={closePanel} />
      ) : null}

      {panel === 'appearance' && !isFixedLayout ? (
        <AppearanceSheet session={session} isDesktop={isDesktop} onClose={closePanel} />
      ) : null}

      {panel === 'shortcuts' ? <EpubShortcutsOverlay onClose={closePanel} /> : null}
    </>
  );
}
