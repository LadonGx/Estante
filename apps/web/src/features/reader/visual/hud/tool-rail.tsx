import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { workPath } from '../../../../app/routes';
import { READER_LABELS } from '../../../../constants/labels';
import { IconArrowLeft } from '../../../../ui';
import { IconSliders } from '../../../work/work-icons';
import type { ReaderPanel } from '../types';
import { IconFullscreenEnter, IconFullscreenExit, IconList, IconQuestionCircle } from './hud-icons';
import styles from './tool-rail.module.css';

export interface ToolRailProps {
  workId: string;
  isDesktop: boolean;
  panel: ReaderPanel;
  onPanelChange: (panel: ReaderPanel) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export function ToolRail({
  workId,
  isDesktop,
  panel,
  onPanelChange,
  isFullscreen,
  onToggleFullscreen,
}: ToolRailProps): ReactElement {
  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const fullscreenLabel = isFullscreen ? READER_LABELS.exitFullscreen : READER_LABELS.fullscreen;

  const toolbarClasses = isDesktop ? styles.toolbar : `${styles.toolbar} ${styles.horizontal}`;

  function togglePanel(target: Exclude<ReaderPanel, 'none'>): void {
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

      {canFullscreen ? (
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

      <button
        type="button"
        className={panel === 'settings' ? `${styles.item} ${styles.itemActive}` : styles.item}
        aria-label={READER_LABELS.settings}
        aria-expanded={panel === 'settings'}
        onClick={() => togglePanel('settings')}
      >
        <IconSliders size={20} />
        <span className={styles.tooltip} aria-hidden="true">
          {READER_LABELS.settings}
        </span>
      </button>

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
