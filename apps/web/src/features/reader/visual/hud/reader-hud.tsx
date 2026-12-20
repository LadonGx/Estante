import { useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { DESKTOP_QUERY, useMediaQuery } from '../../../../app/use-media-query';
import type { ReaderSession } from '../../../../data/repos';
import type { ReaderPanel } from '../types';
import { FileNavigator } from './file-navigator';
import { FilesDrawer } from './files-drawer';
import { PageSlider } from './page-slider';
import { SettingsSheet } from './settings-sheet';
import { ShortcutsOverlay } from './shortcuts-overlay';
import { TitleChip } from './title-chip';
import { ToolRail } from './tool-rail';
import styles from './reader-hud.module.css';

export interface ReaderHudProps {
  visible: boolean;
  session: ReaderSession;
  pageIndex: number;
  total: number;
  onPageChange(pageIndex: number): void;
  panel: ReaderPanel;
  onPanelChange(panel: ReaderPanel): void;
  isFullscreen: boolean;
  onToggleFullscreen(): void;
}

export function ReaderHud({
  visible,
  session,
  pageIndex,
  total,
  onPageChange,
  panel,
  onPanelChange,
  isFullscreen,
  onToggleFullscreen,
}: ReaderHudProps): ReactElement {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const chipsRef = useRef<HTMLDivElement>(null);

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
        data-testid="reader-hud-chips"
      >
        <div className={styles.topRow}>
          <div className={styles.titleSlot}>
            <TitleChip title={session.work.title} />
          </div>
          <FileNavigator currentFile={session.file} files={session.files} />
        </div>

        <div className={styles.sliderSlot}>
          <PageSlider pageIndex={pageIndex} total={total} onPageChange={onPageChange} />
        </div>

        <div className={isDesktop ? styles.railRight : styles.railBottom}>
          <ToolRail
            workId={session.work.id}
            isDesktop={isDesktop}
            panel={panel}
            onPanelChange={onPanelChange}
            isFullscreen={isFullscreen}
            onToggleFullscreen={onToggleFullscreen}
          />
        </div>
      </div>

      {panel === 'files' ? (
        <FilesDrawer session={session} isDesktop={isDesktop} onClose={closePanel} />
      ) : null}

      {panel === 'settings' ? (
        <SettingsSheet session={session} isDesktop={isDesktop} onClose={closePanel} />
      ) : null}

      {panel === 'shortcuts' ? <ShortcutsOverlay onClose={closePanel} /> : null}
    </>
  );
}
