import type { CSSProperties, MouseEvent, PointerEvent, ReactElement } from 'react';
import { Link } from 'react-router';
import type { ProgressBarPosition } from '@estante/shared';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import {
  IconChevronLeft,
  IconChevronRight,
  IconFullscreenEnter,
  IconFullscreenExit,
  IconKeyboard,
  IconList,
  IconLongStrip,
  IconSinglePage,
  IconSliders,
} from './reader-icons';
import {
  PHONE_TOOL_ROW_GAP,
  PHONE_TOOL_ROW_HEIGHT,
  PROGRESS_BAR_BOTTOM_INSET,
  TOOL_RAIL_EDGE_GAP,
  TOOL_RAIL_WIDTH,
} from './use-reader-chrome';
import styles from './reader-tool-rail.module.css';

export type ReaderControlsPanel = 'none' | 'files' | 'settings' | 'shortcuts';

export interface ReaderModeTool {
  current: 'single' | 'double' | 'longStrip';
  label: string;
  onCycle: () => void;
}

export interface ReaderToolRailProps {
  layout: ReaderLayout;
  railSide: 'left' | 'right';
  barPosition: ProgressBarPosition;
  hasChapters: boolean;
  chaptersNoun: 'chapters' | 'volumes';
  previousFileHref: string | null;
  nextFileHref: string | null;
  mode?: ReaderModeTool;
  activePanel: ReaderControlsPanel;
  onTogglePanel: (panel: Exclude<ReaderControlsPanel, 'none'>) => void;
  isFullscreen: boolean;
  canFullscreen: boolean;
  onToggleFullscreen: () => void;
}

const RAIL_SIZE_VARS = {
  '--rail-width': `${TOOL_RAIL_WIDTH}px`,
  '--rail-edge-gap': `${TOOL_RAIL_EDGE_GAP}px`,
  '--phone-row-height': `${PHONE_TOOL_ROW_HEIGHT}px`,
  '--phone-row-gap': `${PHONE_TOOL_ROW_GAP}px`,
  '--bar-top-clearance': `${PROGRESS_BAR_BOTTOM_INSET}px`,
} as CSSProperties;

function stopEvent(event: MouseEvent | PointerEvent): void {
  event.stopPropagation();
}

export function ReaderToolRail({
  layout,
  railSide,
  barPosition,
  hasChapters,
  chaptersNoun,
  previousFileHref,
  nextFileHref,
  mode,
  activePanel,
  onTogglePanel,
  isFullscreen,
  canFullscreen,
  onToggleFullscreen,
}: ReaderToolRailProps): ReactElement {
  const chaptersLabel =
    chaptersNoun === 'volumes' ? READER_CONTROLS_LABELS.volumes : READER_CONTROLS_LABELS.chapters;
  const previousLabel =
    chaptersNoun === 'volumes'
      ? READER_CONTROLS_LABELS.previousVolume
      : READER_CONTROLS_LABELS.previousChapter;
  const nextLabel =
    chaptersNoun === 'volumes'
      ? READER_CONTROLS_LABELS.nextVolume
      : READER_CONTROLS_LABELS.nextChapter;
  const fullscreenLabel = isFullscreen
    ? READER_CONTROLS_LABELS.exitFullscreen
    : READER_CONTROLS_LABELS.fullscreen;

  if (layout === 'phone') {
    return (
      <div className={styles.phoneSlot} style={RAIL_SIZE_VARS}>
        <div
          role="toolbar"
          aria-label={READER_CONTROLS_LABELS.tools}
          aria-orientation="horizontal"
          className={styles.phoneRow}
          onPointerDown={stopEvent}
          onClick={stopEvent}
        >
          {hasChapters ? (
            previousFileHref !== null ? (
              <Link to={previousFileHref} className={styles.item} aria-label={previousLabel}>
                <IconChevronLeft size={20} />
              </Link>
            ) : (
              <button type="button" className={styles.item} aria-label={previousLabel} disabled>
                <IconChevronLeft size={20} />
              </button>
            )
          ) : null}

          {hasChapters ? (
            <button
              type="button"
              className={
                activePanel === 'files' ? `${styles.item} ${styles.itemActive}` : styles.item
              }
              aria-label={chaptersLabel}
              aria-expanded={activePanel === 'files'}
              onClick={() => onTogglePanel('files')}
            >
              <IconList size={20} />
            </button>
          ) : null}

          <button
            type="button"
            className={
              activePanel === 'settings' ? `${styles.item} ${styles.itemActive}` : styles.item
            }
            aria-label={READER_CONTROLS_LABELS.settings}
            aria-expanded={activePanel === 'settings'}
            onClick={() => onTogglePanel('settings')}
          >
            <IconSliders size={20} />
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
            </button>
          ) : null}

          {hasChapters ? (
            nextFileHref !== null ? (
              <Link to={nextFileHref} className={styles.item} aria-label={nextLabel}>
                <IconChevronRight size={20} />
              </Link>
            ) : (
              <button type="button" className={styles.item} aria-label={nextLabel} disabled>
                <IconChevronRight size={20} />
              </button>
            )
          ) : null}
        </div>
      </div>
    );
  }

  const isPhoneLandscape = layout === 'phone-landscape';
  const modeAccessibleName = mode ? READER_CONTROLS_LABELS.readingModeCurrent(mode.label) : '';

  return (
    <div
      className={styles.railSlot}
      style={RAIL_SIZE_VARS}
      data-side={railSide}
      data-bar={barPosition}
      data-layout={layout}
    >
      <div
        role="toolbar"
        aria-label={READER_CONTROLS_LABELS.tools}
        aria-orientation="vertical"
        className={styles.rail}
        onPointerDown={stopEvent}
        onClick={stopEvent}
      >
        {hasChapters ? (
          <button
            type="button"
            className={
              activePanel === 'files' ? `${styles.item} ${styles.itemActive}` : styles.item
            }
            aria-label={chaptersLabel}
            aria-expanded={activePanel === 'files'}
            onClick={() => onTogglePanel('files')}
          >
            <IconList size={20} />
            <span className={styles.tooltip} aria-hidden="true">
              {chaptersLabel} (C)
            </span>
          </button>
        ) : null}

        {!isPhoneLandscape && mode ? (
          <button
            type="button"
            className={styles.item}
            aria-label={modeAccessibleName}
            onClick={mode.onCycle}
          >
            {mode.current === 'single' ? <IconSinglePage size={20} /> : <IconLongStrip size={20} />}
            <span className={styles.tooltip} aria-hidden="true">
              {modeAccessibleName}
            </span>
          </button>
        ) : null}

        {isPhoneLandscape ? (
          <button
            type="button"
            className={
              activePanel === 'settings' ? `${styles.item} ${styles.itemActive}` : styles.item
            }
            aria-label={READER_CONTROLS_LABELS.settings}
            aria-expanded={activePanel === 'settings'}
            onClick={() => onTogglePanel('settings')}
          >
            <IconSliders size={20} />
            <span className={styles.tooltip} aria-hidden="true">
              {READER_CONTROLS_LABELS.settings} (S)
            </span>
          </button>
        ) : null}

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
              {fullscreenLabel} (F)
            </span>
          </button>
        ) : null}

        {!isPhoneLandscape ? (
          <>
            <button
              type="button"
              className={
                activePanel === 'settings' ? `${styles.item} ${styles.itemActive}` : styles.item
              }
              aria-label={READER_CONTROLS_LABELS.settings}
              aria-expanded={activePanel === 'settings'}
              onClick={() => onTogglePanel('settings')}
            >
              <IconSliders size={20} />
              <span className={styles.tooltip} aria-hidden="true">
                {READER_CONTROLS_LABELS.settings} (S)
              </span>
            </button>

            <button
              type="button"
              className={
                activePanel === 'shortcuts' ? `${styles.item} ${styles.itemActive}` : styles.item
              }
              aria-label={READER_CONTROLS_LABELS.shortcuts}
              aria-expanded={activePanel === 'shortcuts'}
              onClick={() => onTogglePanel('shortcuts')}
            >
              <IconKeyboard size={20} />
              <span className={styles.tooltip} aria-hidden="true">
                {READER_CONTROLS_LABELS.shortcuts} (?)
              </span>
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
