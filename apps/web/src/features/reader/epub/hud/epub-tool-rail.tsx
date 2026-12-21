import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { workPath } from '../../../../app/routes';
import { EPUB_LABELS, READER_LABELS } from '../../../../constants/labels';
import { IconArrowLeft } from '../../../../ui';
import {
  IconFullscreenEnter,
  IconFullscreenExit,
  IconList,
  IconQuestionCircle,
} from '../../visual/hud/hud-icons';
import type { EpubPanel } from '../types';
import { IconToc } from './hud-icons';
import styles from './epub-tool-rail.module.css';

export interface EpubToolRailProps {
  workId: string;
  isDesktop: boolean;
  hasMultipleFiles: boolean;
  isFixedLayout: boolean;
  panel: EpubPanel;
  onPanelChange: (panel: EpubPanel) => void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  onToggleFullscreen: () => void;
}

export function EpubToolRail({
  workId,
  isDesktop,
  hasMultipleFiles,
  isFixedLayout,
  panel,
  onPanelChange,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
}: EpubToolRailProps): ReactElement {
  const fullscreenLabel = isFullscreen ? READER_LABELS.exitFullscreen : READER_LABELS.fullscreen;
  const toolbarClasses = isDesktop ? styles.toolbar : `${styles.toolbar} ${styles.horizontal}`;

  function togglePanel(target: Exclude<EpubPanel, 'none'>): void {
    onPanelChange(panel === target ? 'none' : target);
  }

  return (
    <div
      role="toolbar"
      aria-label={READER_LABELS.tools}
      aria-orientation={isDesktop ? 'vertical' : 'horizontal'}
      className={toolbarClasses}
      onClick={(event) => event.stopPropagation()}
    >
      <Link to={workPath(workId)} className={styles.item} aria-label={READER_LABELS.back}>
        <IconArrowLeft size={20} />
        <span className={styles.tooltip} aria-hidden="true">
          {READER_LABELS.back}
        </span>
      </Link>

      <button
        type="button"
        className={panel === 'toc' ? `${styles.item} ${styles.itemActive}` : styles.item}
        aria-label={EPUB_LABELS.toc}
        aria-expanded={panel === 'toc'}
        onClick={() => togglePanel('toc')}
      >
        <IconToc size={20} />
        <span className={styles.tooltip} aria-hidden="true">
          {EPUB_LABELS.toc}
        </span>
      </button>

      {hasMultipleFiles ? (
        <button
          type="button"
          className={panel === 'files' ? `${styles.item} ${styles.itemActive}` : styles.item}
          aria-label={READER_LABELS.files}
          aria-expanded={panel === 'files'}
          onClick={() => togglePanel('files')}
        >
          <IconList size={20} />
          <span className={styles.tooltip} aria-hidden="true">
            {READER_LABELS.files}
          </span>
        </button>
      ) : null}

      {!isFixedLayout ? (
        <button
          type="button"
          className={panel === 'appearance' ? `${styles.item} ${styles.itemActive}` : styles.item}
          aria-label={EPUB_LABELS.appearance}
          aria-expanded={panel === 'appearance'}
          onClick={() => togglePanel('appearance')}
        >
          <span className={styles.appearanceGlyph} aria-hidden="true">
            {EPUB_LABELS.appearanceIcon}
          </span>
          <span className={styles.tooltip} aria-hidden="true">
            {EPUB_LABELS.appearance}
          </span>
        </button>
      ) : null}

      {fullscreenSupported ? (
        <button
          type="button"
          className={isFullscreen ? `${styles.item} ${styles.itemActive}` : styles.item}
          aria-label={fullscreenLabel}
          aria-pressed={isFullscreen}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? <IconFullscreenExit size={20} /> : <IconFullscreenEnter size={20} />}
          <span className={styles.tooltip} aria-hidden="true">
            {fullscreenLabel}
          </span>
        </button>
      ) : null}

      {isDesktop ? (
        <button
          type="button"
          className={panel === 'shortcuts' ? `${styles.item} ${styles.itemActive}` : styles.item}
          aria-label={READER_LABELS.shortcuts}
          aria-expanded={panel === 'shortcuts'}
          onClick={() => togglePanel('shortcuts')}
        >
          <IconQuestionCircle size={20} />
          <span className={styles.tooltip} aria-hidden="true">
            {READER_LABELS.shortcuts}
          </span>
        </button>
      ) : null}
    </div>
  );
}
