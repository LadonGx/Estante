import { useId } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent, ReactElement } from 'react';
import { Link } from 'react-router';
import type { ProgressBarPosition } from '@estante/shared';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import {
  IconChevronLeft,
  IconChevronRight,
  IconDoublePage,
  IconFullscreenEnter,
  IconFullscreenExit,
  IconKeyboard,
  IconList,
  IconLongStrip,
  IconPause,
  IconPlay,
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

export interface ReaderAutoReadTool {
  running: boolean;
  /** Nothing left to read. */
  disabled: boolean;
  /** To the next turn or step; `null` while stopped or scrolling continuously. */
  seconds: number | null;
  onToggle: () => void;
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
  autoRead?: ReaderAutoReadTool;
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

/** ▶ and ⏸, with the seconds of the countdown under the pause. Only the rail has a tooltip. */
function AutoReadButton({
  tool,
  tooltip,
}: {
  tool: ReaderAutoReadTool;
  tooltip: boolean;
}): ReactElement {
  const { running, disabled, seconds, onToggle } = tool;
  const countdownId = useId();
  const label = running
    ? READER_CONTROLS_LABELS.autoReadStop
    : READER_CONTROLS_LABELS.autoReadStart;
  return (
    <button
      type="button"
      className={[
        styles.item,
        running ? styles.itemActive : undefined,
        seconds !== null ? styles.counting : undefined,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={label}
      aria-pressed={running}
      // Read with the button, never announced on its own.
      aria-describedby={seconds !== null ? countdownId : undefined}
      disabled={disabled}
      data-auto-read=""
      onClick={onToggle}
    >
      {running ? <IconPause size={seconds === null ? 20 : 16} /> : <IconPlay size={20} />}
      {seconds !== null ? (
        <>
          <span className={styles.seconds} aria-hidden="true">
            {seconds}
          </span>
          <span id={countdownId} className="visually-hidden">
            {READER_CONTROLS_LABELS.autoReadCountdown(seconds)}
          </span>
        </>
      ) : null}
      {tooltip ? (
        <span className={styles.tooltip} aria-hidden="true">
          {label} (P)
        </span>
      ) : null}
    </button>
  );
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
  autoRead,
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

          {autoRead ? <AutoReadButton tool={autoRead} tooltip={false} /> : null}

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
            {mode.current === 'single' ? (
              <IconSinglePage size={20} />
            ) : mode.current === 'double' ? (
              <IconDoublePage size={20} />
            ) : (
              <IconLongStrip size={20} />
            )}
            <span className={styles.tooltip} aria-hidden="true">
              {modeAccessibleName}
            </span>
          </button>
        ) : null}

        {autoRead ? <AutoReadButton tool={autoRead} tooltip /> : null}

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
