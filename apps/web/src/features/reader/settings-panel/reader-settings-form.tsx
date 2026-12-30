import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import {
  LANDSCAPE_QUERY,
  TOUCH_ONLY_QUERY,
  TOUCH_QUERY,
  useMediaQuery,
  useReaderLayout,
} from '../../../app/use-media-query';
import {
  PROGRESS_BAR_LABELS,
  READER_CONTROLS_LABELS,
  READER_OPTIONS_LABELS,
  READER_SETTINGS_LABELS,
} from '../../../constants/labels';
import { useAppSettings, type ReaderSettingsValues } from '../../../data/repos';
import { Button, useToast } from '../../../ui';
import { knownProgressBar } from '../shared/controls-placement';
import { ProgressBarPicker } from '../shared/progress-bar-picker';
import { FALLBACK_VIEWPORT_WIDTH } from '../visual/long-strip-metrics';
import { stripBaseWidth, type Fit } from '../visual/page-size';
import { shownMode, visibleOptions } from '../visual/reader-options';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_SLIDER_STEP } from '../visual/zoom';
import { SliderRow, SwitchRow } from './option-rows';
import {
  restoreReaderSettings,
  saveReaderSettings,
  subscribeReaderSettings,
  type ReaderSettingsPatch,
  type ReaderSettingsSection,
} from './save-reader-settings';
import { SegmentedControl, type SegmentedOption } from './segmented-control';
import { splitSliderDraft, type SliderDraft, type SliderWriter } from './slider-writer';
import { useSliderWriter } from './use-slider-writer';
import styles from './reader-settings-form.module.css';

export type { ReaderSettingsSection };

export interface ReaderSettingsFormProps {
  workId: string;
  sections: ReaderSettingsSection[];
  value: ReaderSettingsValues;
  /** "Concluir": the host closes. Changes are already saved. */
  onDone: () => void;
  /** Says at the top that the settings belong to this work. Off where the host already says it. */
  hint?: boolean;
  /** Only the reader gives it. Without it, `Zoom` is not shown. Never saved. */
  zoom?: { value: number; onChange(zoom: number): void };
  /** What a slider shows while it moves, before it is written; `null` when nothing is moving. */
  onDraft?(patch: Partial<ReaderSettingsValues['visual']> | null): void;
  /** The same for the sliders of the text: the book shows it while the slider moves. */
  onTextDraft?(patch: Partial<ReaderSettingsValues['text']> | null): void;
  /** Width in px of the reading area, without the drawer. Only the reader knows it. */
  stageWidth?: number;
}

type Visual = ReaderSettingsValues['visual'];
type Text = ReaderSettingsValues['text'];
type DirectionChoice = 'auto' | 'rtl' | 'ltr';

interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  dotClassName?: string;
}

interface ChoiceRadioGroupProps<T extends string> {
  label: string;
  options: ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** Radio group of color samples: the backgrounds of the pages and the themes of the text. */
function ChoiceRadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: ChoiceRadioGroupProps<T>): ReactElement {
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);

  function focusAndSelect(nextIndex: number): void {
    const nextOption = options[nextIndex];
    if (!nextOption) return;
    onChange(nextOption.value);
    optionRefs.current[nextIndex]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    if (options.length === 0) return;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': {
        event.preventDefault();
        focusAndSelect((index + 1) % options.length);
        break;
      }
      case 'ArrowLeft':
      case 'ArrowUp': {
        event.preventDefault();
        focusAndSelect((index - 1 + options.length) % options.length);
        break;
      }
      case 'Home': {
        event.preventDefault();
        focusAndSelect(0);
        break;
      }
      case 'End': {
        event.preventDefault();
        focusAndSelect(options.length - 1);
        break;
      }
      default:
        break;
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={[styles.samples, className].filter(Boolean).join(' ')}
    >
      {options.map((option, index) => {
        const isSelected = option.value === value;
        const isTabbable = isSelected || (selectedIndex === -1 && index === 0);

        return (
          <button
            key={option.value}
            ref={(element) => {
              optionRefs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isTabbable ? 0 : -1}
            className={styles.sample}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span
              className={`${styles.sampleDot} ${option.dotClassName ?? ''}`.trim()}
              aria-hidden="true"
            />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const MODE_OPTIONS: SegmentedOption<Visual['mode']>[] = [
  { value: 'single', label: READER_OPTIONS_LABELS.modeSingle },
  { value: 'double', label: READER_OPTIONS_LABELS.modeDouble },
  { value: 'longStrip', label: READER_OPTIONS_LABELS.modeLongStrip },
];

/** A window that is not wider than tall has no double page. */
const NARROW_MODE_OPTIONS = MODE_OPTIONS.filter((option) => option.value !== 'double');

const DIRECTION_OPTIONS: SegmentedOption<DirectionChoice>[] = [
  { value: 'auto', label: READER_OPTIONS_LABELS.directionAuto },
  {
    value: 'rtl',
    label: READER_OPTIONS_LABELS.directionLeft,
    shortLabel: READER_OPTIONS_LABELS.directionLeftShort,
  },
  {
    value: 'ltr',
    label: READER_OPTIONS_LABELS.directionRight,
    shortLabel: READER_OPTIONS_LABELS.directionRightShort,
  },
];

const FIT_OPTIONS: SegmentedOption<Visual['fit']>[] = [
  { value: 'screen', label: READER_OPTIONS_LABELS.sizeScreen },
  { value: 'width', label: READER_OPTIONS_LABELS.sizeWidth },
  { value: 'original', label: READER_OPTIONS_LABELS.sizeOriginal },
];

const AUTO_SCROLL_OPTIONS: SegmentedOption<Visual['autoScrollMode']>[] = [
  { value: 'continuous', label: READER_OPTIONS_LABELS.autoScrollContinuous },
  { value: 'step', label: READER_OPTIONS_LABELS.autoScrollStep },
];

const SCROLL_STYLE_OPTIONS: SegmentedOption<Visual['scrollStyle']>[] = [
  { value: 'smooth', label: READER_OPTIONS_LABELS.scrollStyleSmooth },
  { value: 'instant', label: READER_OPTIONS_LABELS.scrollStyleInstant },
];

const BACKGROUND_OPTIONS: ChoiceOption<Visual['background']>[] = [
  {
    value: 'default',
    label: READER_OPTIONS_LABELS.backgroundDefault,
    dotClassName: styles.dotDefault,
  },
  { value: 'oled', label: READER_OPTIONS_LABELS.backgroundOled, dotClassName: styles.dotOled },
  { value: 'white', label: READER_OPTIONS_LABELS.backgroundWhite, dotClassName: styles.dotWhite },
];

const THEME_OPTIONS: ChoiceOption<Text['theme']>[] = [
  { value: 'paper', label: READER_SETTINGS_LABELS.themePaper, dotClassName: styles.dotPaper },
  { value: 'sepia', label: READER_SETTINGS_LABELS.themeSepia, dotClassName: styles.dotSepia },
  { value: 'dark', label: READER_SETTINGS_LABELS.themeDark, dotClassName: styles.dotDark },
  { value: 'oled', label: READER_SETTINGS_LABELS.themeOled, dotClassName: styles.dotOled },
];

/** Each sample is written in its own font. */
const FONT_OPTIONS: SegmentedOption<Text['font']>[] = [
  { value: 'serif', label: READER_SETTINGS_LABELS.fontSerif, className: styles.fontSerif },
  { value: 'sans', label: READER_SETTINGS_LABELS.fontSans, className: styles.fontSans },
];

const MIN_FONT_SIZE = 50;
const MAX_FONT_SIZE = 300;
const FONT_SIZE_STEP = 10;
const MIN_COLUMN_WIDTH = 50;
const MAX_COLUMN_WIDTH = 72;

function withPatch(values: ReaderSettingsValues, patch: ReaderSettingsPatch): ReaderSettingsValues {
  return {
    visual: { ...values.visual, ...patch.visual },
    text: { ...values.text, ...patch.text },
  };
}

/**
 * What is stored plus the form's own changes still on the way. The stored values are the newest of
 * `value` and the result of a write made on screen, which the live query may not have delivered.
 */
function useShownSettings(workId: string, value: ReaderSettingsValues) {
  const [stored, setStored] = useState(value);
  const [pending, setPending] = useState<{ id: number; patch: ReaderSettingsPatch }[]>([]);
  const [source, setSource] = useState({ workId, value });
  const lastId = useRef(0);

  if (source.workId !== workId || source.value !== value) {
    if (source.workId !== workId) setPending([]);
    setSource({ workId, value });
    setStored(value);
  }

  useEffect(() => subscribeReaderSettings(workId, setStored), [workId]);

  return {
    shown: pending.reduce((values, entry) => withPatch(values, entry.patch), stored),
    /** Shows `patch` until its write is over, however it ends. */
    showWhileWriting(patch: ReaderSettingsPatch, writing: Promise<boolean>): void {
      const id = ++lastId.current;
      setPending((list) => [...list, { id, patch }]);
      void writing.then(() => setPending((list) => list.filter((entry) => entry.id !== id)));
    },
  };
}

/** The zoom slider: the thumb follows at once, the reader hears it once per frame. */
function useZoomSlider(zoom: ReaderSettingsFormProps['zoom']) {
  const [moving, setMoving] = useState<number | null>(null);
  const target = useRef(zoom);
  const waiting = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  useLayoutEffect(() => {
    target.current = zoom;
  });

  function cancel(): number | null {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const value = waiting.current;
    waiting.current = null;
    return value;
  }

  function send(): void {
    const value = cancel();
    if (value === null) return;
    target.current?.onChange(value);
    setMoving(null);
  }

  // Closing the panel in the middle of a drag keeps the last position.
  const sendRef = useRef(send);
  useLayoutEffect(() => {
    sendRef.current = send;
  });
  useEffect(() => () => sendRef.current(), []);

  return {
    value: moving ?? zoom?.value ?? MIN_ZOOM,
    move(value: number): void {
      setMoving(value);
      waiting.current = value;
      frame.current ??= requestAnimationFrame(() => sendRef.current());
    },
    reset(): void {
      cancel();
      setMoving(null);
      target.current?.onChange(MIN_ZOOM);
    },
  };
}

function subscribeResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

/**
 * The width of the strip while it is automatic, as a % of the reading area; of the window where
 * there is no reader.
 */
function useAutomaticStripWidth(fit: Fit, readingWidth: number | undefined): number {
  const windowWidth = useSyncExternalStore(subscribeResize, () => window.innerWidth);
  const stageWidth = readingWidth || windowWidth || FALLBACK_VIEWPORT_WIDTH;
  const width = stripBaseWidth({ stageWidth, fit, stripWidth: null, stretch: false, zoom: 1 });
  return Math.round(Math.min(100, Math.max(10, (width / stageWidth) * 100)));
}

export function ReaderSettingsForm(props: ReaderSettingsFormProps): ReactElement {
  const writer = useSliderWriter(props.workId, props.value, props.onDraft, props.onTextDraft);
  return <ReaderSettingsFields {...props} writer={writer} />;
}

/**
 * The form with a slider writer of the caller, for a host that outlives it: the panel of the reader
 * keeps the draft of a slider until the stored value arrives, also after it closed.
 */
export function ReaderSettingsFields({
  workId,
  sections,
  value,
  onDone,
  hint = true,
  zoom,
  stageWidth,
  writer,
}: ReaderSettingsFormProps & { writer: SliderWriter }): ReactElement {
  const barLabelId = useId();
  const textTitleId = useId();
  const textBarLabelId = useId();
  const barHintId = useId();
  const modeHintId = useId();
  const toast = useToast();
  const appSettings = useAppSettings();
  const showVisual = sections.includes('visual');
  const showText = sections.includes('text');
  const { shown, showWhileWriting } = useShownSettings(workId, value);
  const layout = useReaderLayout();

  const draft = splitSliderDraft(useSyncExternalStore(writer.subscribe, writer.getDraft));
  const visual = { ...shown.visual, ...draft.visual };
  const text = { ...shown.text, ...draft.text };
  const canShowDouble = useMediaQuery(LANDSCAPE_QUERY);
  const touch = useMediaQuery(TOUCH_QUERY);
  const touchOnly = useMediaQuery(TOUCH_ONLY_QUERY);
  // For display only: a stored `double` stays stored unless the person chooses.
  const mode = shownMode(visual.mode, canShowDouble);
  const options = visibleOptions({
    mode,
    fit: visual.fit,
    stripWidth: visual.stripWidth,
    autoScrollMode: visual.autoScrollMode,
    inReader: zoom !== undefined,
    touch,
  });
  const automaticWidth = useAutomaticStripWidth(visual.fit, stageWidth);
  const zoomSlider = useZoomSlider(zoom);

  // Closing the panel, or changing its frame, writes what a slider left waiting.
  useEffect(() => () => writer.flushNow(), [writer]);
  // A work without a choice follows the app; until that is read, nothing is selected.
  const barPosition = knownProgressBar(shown.visual.progressBar, appSettings);
  const textBarPosition = knownProgressBar(shown.text.progressBar, appSettings);

  function save(patch: ReaderSettingsPatch): void {
    showWhileWriting(patch, saveReaderSettings(workId, patch, toast));
  }

  function saveVisual(patch: Partial<Visual>): void {
    save({ visual: patch });
  }

  function saveText(patch: Partial<Text>): void {
    save({ text: patch });
  }

  function restoreDefaults(): void {
    // Queued before the restore: nothing late is written over the defaults, and "Desfazer" gives
    // back what the sliders showed.
    writer.flushNow();
    const restoring = restoreReaderSettings(workId, sections, toast);
    const defaults: SliderDraft = {
      ...(showVisual ? DEFAULT_READER_SETTINGS.visual : null),
      ...(showText ? DEFAULT_READER_SETTINGS.text : null),
    };
    writer.reset(defaults, restoring);
    if (showVisual) zoomSlider.reset();
    showWhileWriting(
      {
        visual: showVisual ? { ...DEFAULT_READER_SETTINGS.visual } : undefined,
        text: showText ? { ...DEFAULT_READER_SETTINGS.text } : undefined,
      },
      restoring,
    );
  }

  return (
    <div className={styles.form}>
      <div className={styles.options}>
        {hint ? (
          <p className={styles.headerHint}>{READER_CONTROLS_LABELS.settingsSubtitle}</p>
        ) : null}

        {showVisual ? (
          <div className={styles.visual}>
            <div className={styles.card}>
              <div className={styles.row}>
                <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.readingMode}</span>
                <SegmentedControl
                  variant="pill"
                  label={READER_OPTIONS_LABELS.readingMode}
                  describedBy={canShowDouble ? undefined : modeHintId}
                  options={canShowDouble ? MODE_OPTIONS : NARROW_MODE_OPTIONS}
                  value={mode}
                  onChange={(next) => saveVisual({ mode: next })}
                />
                {canShowDouble ? null : (
                  <p id={modeHintId} className={styles.hint}>
                    {READER_OPTIONS_LABELS.doubleNeedsLandscape}
                  </p>
                )}
              </div>
              {options.has('doubleOffset') ? (
                <SwitchRow
                  title={READER_OPTIONS_LABELS.doubleOffset}
                  hint={READER_OPTIONS_LABELS.doubleOffsetHint}
                  checked={visual.doubleOffset}
                  onChange={(doubleOffset) => saveVisual({ doubleOffset })}
                />
              ) : null}
              {options.has('stripWidth') ? (
                <SliderRow
                  title={READER_OPTIONS_LABELS.stripWidth}
                  valueText={
                    visual.stripWidth === null
                      ? READER_OPTIONS_LABELS.stripWidthAuto
                      : READER_OPTIONS_LABELS.percentValue(visual.stripWidth)
                  }
                  value={visual.stripWidth ?? automaticWidth}
                  min={10}
                  max={100}
                  step={1}
                  onChange={(next) => writer.move('stripWidth', next)}
                />
              ) : null}
              {options.has('stripGap') ? (
                <SliderRow
                  title={READER_OPTIONS_LABELS.stripGap}
                  valueText={READER_OPTIONS_LABELS.gapValue(visual.stripGap)}
                  value={visual.stripGap}
                  min={0}
                  max={48}
                  step={1}
                  onChange={(next) => writer.move('stripGap', next)}
                />
              ) : null}
              {options.has('direction') ? (
                <div className={styles.row}>
                  <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.direction}</span>
                  <SegmentedControl
                    variant="pill"
                    label={READER_OPTIONS_LABELS.direction}
                    options={DIRECTION_OPTIONS}
                    value={visual.direction ?? 'auto'}
                    onChange={(choice) =>
                      saveVisual({ direction: choice === 'auto' ? null : choice })
                    }
                  />
                </div>
              ) : null}
              <div className={styles.row}>
                <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.imageSize}</span>
                <SegmentedControl
                  variant="pill"
                  label={READER_OPTIONS_LABELS.imageSize}
                  options={FIT_OPTIONS}
                  value={visual.fit}
                  onChange={(fit) => saveVisual({ fit })}
                />
              </div>
              {options.has('zoom') ? (
                <SliderRow
                  title={READER_OPTIONS_LABELS.zoom}
                  valueText={READER_OPTIONS_LABELS.zoomValue(zoomSlider.value)}
                  value={zoomSlider.value}
                  min={MIN_ZOOM}
                  max={MAX_ZOOM}
                  step={ZOOM_SLIDER_STEP}
                  onChange={zoomSlider.move}
                />
              ) : null}
              {options.has('stretchSmall') ? (
                <SwitchRow
                  title={READER_OPTIONS_LABELS.stretchSmall}
                  hint={READER_OPTIONS_LABELS.stretchSmallHint}
                  checked={visual.stretchSmall}
                  onChange={(stretchSmall) => saveVisual({ stretchSmall })}
                />
              ) : null}
              <SwitchRow
                title={READER_OPTIONS_LABELS.cropBorders}
                hint={READER_OPTIONS_LABELS.cropBordersHint}
                checked={visual.cropBorders}
                onChange={(cropBorders) => saveVisual({ cropBorders })}
              />
            </div>

            <div className={styles.group}>
              <h3 className={styles.sectionTitle}>{READER_OPTIONS_LABELS.groups.display}</h3>
              <div className={styles.card}>
                <SliderRow
                  title={READER_OPTIONS_LABELS.brightness}
                  valueText={READER_OPTIONS_LABELS.percentValue(visual.brightness)}
                  value={visual.brightness}
                  min={30}
                  max={100}
                  step={1}
                  onChange={(next) => writer.move('brightness', next)}
                />
                <SwitchRow
                  title={READER_OPTIONS_LABELS.warmFilter}
                  hint={READER_OPTIONS_LABELS.warmFilterHint}
                  checked={visual.warmFilter}
                  onChange={(warmFilter) => saveVisual({ warmFilter })}
                />
                <SwitchRow
                  title={READER_OPTIONS_LABELS.grayscale}
                  hint={READER_OPTIONS_LABELS.grayscaleHint}
                  checked={visual.grayscale}
                  onChange={(grayscale) => saveVisual({ grayscale })}
                />
                <div className={styles.row}>
                  <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.background}</span>
                  <ChoiceRadioGroup
                    label={READER_OPTIONS_LABELS.background}
                    options={BACKGROUND_OPTIONS}
                    value={visual.background}
                    onChange={(background) => saveVisual({ background })}
                  />
                </div>
              </div>
            </div>

            <div className={styles.group}>
              <h3 className={styles.sectionTitle}>
                {touchOnly
                  ? READER_OPTIONS_LABELS.groups.autoReadingTouch
                  : READER_OPTIONS_LABELS.groups.autoReading}
              </h3>
              <div className={styles.card}>
                {options.has('autoScrollMode') ? (
                  <div className={styles.row}>
                    <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.autoScroll}</span>
                    <SegmentedControl
                      variant="pill"
                      label={READER_OPTIONS_LABELS.autoScroll}
                      options={AUTO_SCROLL_OPTIONS}
                      value={visual.autoScrollMode}
                      onChange={(autoScrollMode) => saveVisual({ autoScrollMode })}
                    />
                  </div>
                ) : null}
                {options.has('autoScrollSpeed') ? (
                  <SliderRow
                    title={READER_OPTIONS_LABELS.autoScrollSpeed}
                    valueText={READER_OPTIONS_LABELS.speedValue(visual.autoScrollSpeed)}
                    value={visual.autoScrollSpeed}
                    min={20}
                    max={500}
                    step={5}
                    onChange={(next) => writer.move('autoScrollSpeed', next)}
                  />
                ) : null}
                {options.has('autoTurnSeconds') ? (
                  <SliderRow
                    title={
                      mode === 'longStrip'
                        ? READER_OPTIONS_LABELS.autoStep
                        : READER_OPTIONS_LABELS.autoTurn
                    }
                    valueText={READER_OPTIONS_LABELS.secondsValue(visual.autoTurnSeconds)}
                    value={visual.autoTurnSeconds}
                    min={3}
                    max={60}
                    step={1}
                    onChange={(next) => writer.move('autoTurnSeconds', next)}
                  />
                ) : null}
              </div>
            </div>

            <div className={styles.group}>
              <h3 className={styles.sectionTitle}>{READER_OPTIONS_LABELS.groups.controls}</h3>
              <div className={styles.card}>
                <div className={styles.row}>
                  <div className={styles.rowHeader}>
                    <span id={barLabelId} className={styles.blockLabel}>
                      {PROGRESS_BAR_LABELS.title}
                    </span>
                    {barPosition !== null ? (
                      <span className={styles.rowValue}>
                        {PROGRESS_BAR_LABELS.positions[barPosition]}
                      </span>
                    ) : null}
                  </div>
                  <ProgressBarPicker
                    labelledBy={barLabelId}
                    describedBy={barHintId}
                    value={barPosition}
                    onChange={(progressBar) => saveVisual({ progressBar })}
                    className={styles.barPicker}
                  />
                  <p id={barHintId} className={styles.hint}>
                    {touchOnly ? PROGRESS_BAR_LABELS.workHintTouch : PROGRESS_BAR_LABELS.workHint}
                  </p>
                </div>
                {options.has('scrollStep') ? (
                  <SliderRow
                    title={READER_OPTIONS_LABELS.scrollStep}
                    valueText={READER_OPTIONS_LABELS.scrollStepValue(visual.scrollStep)}
                    value={visual.scrollStep}
                    min={25}
                    max={100}
                    step={1}
                    onChange={(next) => writer.move('scrollStep', next)}
                  />
                ) : null}
                {options.has('scrollStyle') ? (
                  <div className={styles.row}>
                    <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.scrollStyle}</span>
                    <SegmentedControl
                      variant="pill"
                      label={READER_OPTIONS_LABELS.scrollStyle}
                      options={SCROLL_STYLE_OPTIONS}
                      value={visual.scrollStyle}
                      onChange={(scrollStyle) => saveVisual({ scrollStyle })}
                    />
                  </div>
                ) : null}
                {options.has('swipeToTurn') ? (
                  <SwitchRow
                    title={READER_OPTIONS_LABELS.swipeToTurn}
                    hint={READER_OPTIONS_LABELS.swipeToTurnHint}
                    checked={visual.swipeToTurn}
                    onChange={(swipeToTurn) => saveVisual({ swipeToTurn })}
                  />
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {showText ? (
          <div className={styles.text}>
            {/* A title of its own only where the visual options are there too. */}
            {showVisual ? (
              <h3 id={textTitleId} className={styles.groupTitle}>
                {READER_SETTINGS_LABELS.text}
              </h3>
            ) : null}
            <div className={styles.card}>
              <div className={styles.row}>
                <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.pageTheme}</span>
                <ChoiceRadioGroup
                  className={styles.themeSamples}
                  label={READER_SETTINGS_LABELS.pageTheme}
                  options={THEME_OPTIONS}
                  value={text.theme}
                  onChange={(theme) => saveText({ theme })}
                />
              </div>
              <div className={styles.row}>
                <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.font}</span>
                <SegmentedControl
                  variant="pill"
                  label={READER_SETTINGS_LABELS.font}
                  options={FONT_OPTIONS}
                  value={text.font}
                  onChange={(font) => saveText({ font })}
                />
              </div>
              <SliderRow
                title={READER_SETTINGS_LABELS.letterSize}
                valueText={READER_SETTINGS_LABELS.letterSizeValue(text.fontSize)}
                value={text.fontSize}
                min={MIN_FONT_SIZE}
                max={MAX_FONT_SIZE}
                step={FONT_SIZE_STEP}
                onChange={(next) => writer.move('fontSize', next)}
              />
              {layout === 'desktop' ? (
                <SliderRow
                  title={READER_SETTINGS_LABELS.columnWidth}
                  titlePrefixId={showVisual ? textTitleId : undefined}
                  valueText={READER_SETTINGS_LABELS.columnLetters(text.columnWidthCh)}
                  value={text.columnWidthCh}
                  min={MIN_COLUMN_WIDTH}
                  max={MAX_COLUMN_WIDTH}
                  step={1}
                  onChange={(next) => writer.move('columnWidthCh', next)}
                />
              ) : null}
            </div>

            <div className={styles.group}>
              {showVisual ? (
                <h4 className={styles.sectionTitle}>{READER_OPTIONS_LABELS.groups.controls}</h4>
              ) : (
                <h3 className={styles.sectionTitle}>{READER_OPTIONS_LABELS.groups.controls}</h3>
              )}
              <div className={styles.card}>
                <div className={styles.row}>
                  <div className={styles.rowHeader}>
                    <span id={textBarLabelId} className={styles.blockLabel}>
                      {PROGRESS_BAR_LABELS.title}
                    </span>
                    {textBarPosition !== null ? (
                      <span className={styles.rowValue}>
                        {PROGRESS_BAR_LABELS.positions[textBarPosition]}
                      </span>
                    ) : null}
                  </div>
                  <ProgressBarPicker
                    // With both sections, "Texto Barra de progresso".
                    labelledBy={showVisual ? `${textTitleId} ${textBarLabelId}` : textBarLabelId}
                    value={textBarPosition}
                    onChange={(progressBar) => saveText({ progressBar })}
                    className={styles.barPicker}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <footer className={styles.footer}>
        <Button variant="ghost" className={styles.restore} onClick={restoreDefaults}>
          {READER_OPTIONS_LABELS.restore}
        </Button>
        <Button variant="primary" className={styles.done} onClick={onDone}>
          {READER_OPTIONS_LABELS.done}
        </Button>
      </footer>
    </div>
  );
}
