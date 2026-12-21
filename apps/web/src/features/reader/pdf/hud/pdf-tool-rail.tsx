import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { workPath } from '../../../../app/routes';
import { EPUB_LABELS, READER_LABELS } from '../../../../constants/labels';
import { IconArrowLeft } from '../../../../ui';
import { IconToc } from '../../epub/hud/hud-icons';
import {
  IconFullscreenEnter,
  IconFullscreenExit,
  IconList,
  IconQuestionCircle,
} from '../../visual/hud/hud-icons';
import type { PdfPanel } from '../types';
import styles from './pdf-tool-rail.module.css';

export interface PdfToolRailProps {
  workId: string;
  isDesktop: boolean;
  hasOutline: boolean;
  hasMultipleFiles: boolean;
  panel: PdfPanel;
  onPanelChange: (panel: PdfPanel) => void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  onToggleFullscreen: () => void;
}

export function PdfToolRail({
  workId,
  isDesktop,
  hasOutline,
  hasMultipleFiles,
  panel,
  onPanelChange,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
}: PdfToolRailProps): ReactElement {
  const fullscreenLabel = isFullscreen ? READER_LABELS.exitFullscreen : READER_LABELS.fullscreen;
  const toolbarClasses = isDesktop ? styles.toolbar : `${styles.toolbar} ${styles.horizontal}`;

  function togglePanel(target: Exclude<PdfPanel, 'none'>): void {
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

      {hasOutline ? (
        <button
          type="button"
          className={panel === 'outline' ? `${styles.item} ${styles.itemActive}` : styles.item}
          aria-label={EPUB_LABELS.toc}
          aria-pressed={panel === 'outline'}
          aria-expanded={panel === 'outline'}
          onClick={() => togglePanel('outline')}
        >
          <IconToc size={20} />
          <span className={styles.tooltip} aria-hidden="true">
            {EPUB_LABELS.toc}
          </span>
        </button>
      ) : null}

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
