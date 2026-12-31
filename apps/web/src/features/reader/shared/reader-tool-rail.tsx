import { useId } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent, ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import type { ProgressBarPosition } from '@estante/shared';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import {
  IconChevronLeft,
  IconChevronRight,
  IconContents,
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
import type { StepTarget } from './reader-top-bar';
import {
  PHONE_TOOL_ROW_GAP,
  PHONE_TOOL_ROW_HEIGHT,
  PROGRESS_BAR_BOTTOM_INSET,
  TOOL_RAIL_EDGE_GAP,
  TOOL_RAIL_WIDTH,
} from './use-reader-chrome';
import styles from './reader-tool-rail.module.css';

export type ReaderControlsPanel = 'none' | 'contents' | 'files' | 'settings' | 'shortcuts';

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
  /** The visual reader: the tool of its chapters, and their arrows on a standing phone. */
  hasChapters?: boolean;
  chaptersNoun?: 'chapters' | 'volumes';
  previousFileHref?: string | null;
  nextFileHref?: string | null;
  /** "Sumário", before every other tool. */
  contents?: boolean;
  /** EPUB and PDF: the name of the tool of the files of the work ("Arquivos"), without arrows. */
  files?: string | null;
  /** `appearance` is the "Aa" of the EPUB, before "Tela cheia" in every layout; `null`, no tool. */
  settings?: 'settings' | 'appearance' | null;
  /** The arrows at the ends of the row of a standing phone, when they are not those of the chapters. */
  phoneSteps?: { previous: StepTarget; next: StepTarget } | null;
  /** In the row of a standing phone, before "Tela cheia": the zoom of the PDF. */
  phoneMiddle?: ReactNode;
  mode?: ReaderModeTool;
  autoRead?: ReaderAutoReadTool;
  activePanel: ReaderControlsPanel;
  // A method, so that a reader may take only the panels it has.
  onTogglePanel(panel: Exclude<ReaderControlsPanel, 'none'>): void;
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

const itemClass = (active: boolean): string | undefined =>
  active ? `${styles.item} ${styles.itemActive}` : styles.item;

interface PanelButtonProps {
  panel: Exclude<ReaderControlsPanel, 'none'>;
  activePanel: ReaderControlsPanel;
  onToggle: ReaderToolRailProps['onTogglePanel'];
  label: string;
  shortcut: string;
  /** Only the rail has a tooltip. */
  tooltip: boolean;
  children: ReactNode;
}

/** A tool that opens a panel. */
function PanelButton({
  panel,
  activePanel,
  onToggle,
  label,
  shortcut,
  tooltip,
  children,
}: PanelButtonProps): ReactElement {
  return (
    <button
      type="button"
      className={itemClass(activePanel === panel)}
      aria-label={label}
      aria-expanded={activePanel === panel}
      onClick={() => onToggle(panel)}
    >
      {children}
      {tooltip ? (
        <span className={styles.tooltip} aria-hidden="true">
          {label} ({shortcut})
        </span>
      ) : null}
    </button>
  );
}

/** An arrow of the row of a standing phone. */
function PhoneStep({ target, icon }: { target: StepTarget; icon: ReactNode }): ReactElement {
  const { label, href, onPress, disabled = false } = target;
  if (typeof href === 'string' && !disabled) {
    return (
      <Link to={href} className={styles.item} aria-label={label}>
        {icon}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={styles.item}
      aria-label={label}
      disabled={disabled || href === null}
      onClick={onPress}
    >
      {icon}
    </button>
  );
}

export function ReaderToolRail({
  layout,
  railSide,
  barPosition,
  hasChapters = false,
  chaptersNoun = 'chapters',
  previousFileHref = null,
  nextFileHref = null,
  contents = false,
  files = null,
  settings = 'settings',
  phoneSteps = null,
  phoneMiddle,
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
  const filesLabel = files ?? (hasChapters ? chaptersLabel : null);
  const chapterSteps = hasChapters
    ? {
        previous: {
          label:
            chaptersNoun === 'volumes'
              ? READER_CONTROLS_LABELS.previousVolume
              : READER_CONTROLS_LABELS.previousChapter,
          href: previousFileHref,
        },
        next: {
          label:
            chaptersNoun === 'volumes'
              ? READER_CONTROLS_LABELS.nextVolume
              : READER_CONTROLS_LABELS.nextChapter,
          href: nextFileHref,
        },
      }
    : null;
  const steps = phoneSteps ?? chapterSteps;
  const fullscreenLabel = isFullscreen
    ? READER_CONTROLS_LABELS.exitFullscreen
    : READER_CONTROLS_LABELS.fullscreen;
  const panel = { activePanel, onToggle: onTogglePanel, tooltip: layout !== 'phone' };

  const listTools = (
    <>
      {contents ? (
        <PanelButton
          {...panel}
          panel="contents"
          label={READER_CONTROLS_LABELS.contents}
          shortcut="T"
        >
          <IconContents size={20} />
        </PanelButton>
      ) : null}

      {filesLabel !== null ? (
        <PanelButton {...panel} panel="files" label={filesLabel} shortcut="C">
          <IconList size={20} />
        </PanelButton>
      ) : null}
    </>
  );

  const settingsTool =
    settings === 'settings' ? (
      <PanelButton {...panel} panel="settings" label={READER_CONTROLS_LABELS.settings} shortcut="S">
        <IconSliders size={20} />
      </PanelButton>
    ) : null;

  const appearanceTool =
    settings === 'appearance' ? (
      <PanelButton
        {...panel}
        panel="settings"
        label={READER_CONTROLS_LABELS.appearance}
        shortcut="S"
      >
        <span className={styles.appearanceIcon} aria-hidden="true">
          {READER_CONTROLS_LABELS.appearanceIcon}
        </span>
      </PanelButton>
    ) : null;

  const fullscreenTool = canFullscreen ? (
    <button
      type="button"
      className={itemClass(isFullscreen)}
      aria-label={fullscreenLabel}
      aria-pressed={isFullscreen}
      onClick={onToggleFullscreen}
    >
      {isFullscreen ? <IconFullscreenExit size={20} /> : <IconFullscreenEnter size={20} />}
      {layout !== 'phone' ? (
        <span className={styles.tooltip} aria-hidden="true">
          {fullscreenLabel} (F)
        </span>
      ) : null}
    </button>
  ) : null;

  if (layout === 'phone') {
    return (
      <div className={styles.phoneSlot} style={RAIL_SIZE_VARS}>
        <div
          role="toolbar"
          aria-label={READER_CONTROLS_LABELS.tools}
          aria-orientation="horizontal"
          className={
            phoneMiddle !== undefined && phoneMiddle !== null
              ? `${styles.phoneRow} ${styles.phoneRowTight}`
              : styles.phoneRow
          }
          onPointerDown={stopEvent}
          onClick={stopEvent}
        >
          {steps !== null ? (
            <PhoneStep target={steps.previous} icon={<IconChevronLeft size={20} />} />
          ) : null}

          {listTools}

          {autoRead ? <AutoReadButton tool={autoRead} tooltip={false} /> : null}

          {settingsTool}
          {appearanceTool}
          {phoneMiddle}
          {fullscreenTool}

          {steps !== null ? (
            <PhoneStep target={steps.next} icon={<IconChevronRight size={20} />} />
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
        {listTools}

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

        {isPhoneLandscape ? settingsTool : null}
        {appearanceTool}
        {fullscreenTool}

        {!isPhoneLandscape ? (
          <>
            {settingsTool}

            <PanelButton
              {...panel}
              panel="shortcuts"
              label={READER_CONTROLS_LABELS.shortcuts}
              shortcut="?"
            >
              <IconKeyboard size={20} />
            </PanelButton>
          </>
        ) : null}
      </div>
    </div>
  );
}
