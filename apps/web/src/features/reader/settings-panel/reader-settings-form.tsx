import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { DEFAULT_APP_SETTINGS, DEFAULT_READER_SETTINGS } from '@estante/shared';
import {
  PROGRESS_BAR_LABELS,
  READER_CONTROLS_LABELS,
  READER_OPTIONS_LABELS,
  READER_SETTINGS_LABELS,
} from '../../../constants/labels';
import { useAppSettings, type ReaderSettingsValues } from '../../../data/repos';
import { Button, useToast } from '../../../ui';
import { ProgressBarPicker } from '../shared/progress-bar-picker';
import { supportedVisual } from '../visual/supported-visual';
import {
  restoreReaderSettings,
  saveReaderSettings,
  subscribeReaderSettings,
  type ReaderSettingsPatch,
  type ReaderSettingsSection,
} from './save-reader-settings';
import { SegmentedControl, type SegmentedOption } from './segmented-control';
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
  variant: 'samples' | 'swatches';
}

/** Radio group of color samples: the backgrounds of the pages and the themes of the text. */
function ChoiceRadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  variant,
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

  const groupClassName = variant === 'samples' ? styles.samples : styles.swatches;
  const optionClassName = variant === 'samples' ? styles.sample : styles.swatch;
  const dotClassName = variant === 'samples' ? styles.sampleDot : styles.swatchDot;

  return (
    <div role="radiogroup" aria-label={label} className={groupClassName}>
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
            className={optionClassName}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span
              className={`${dotClassName} ${option.dotClassName ?? ''}`.trim()}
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
  { value: 'longStrip', label: READER_OPTIONS_LABELS.modeLongStrip },
];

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

const FONT_OPTIONS: SegmentedOption<Text['font']>[] = [
  { value: 'serif', label: READER_SETTINGS_LABELS.fontSerif },
  { value: 'sans', label: READER_SETTINGS_LABELS.fontSans },
];

const MIN_FONT_SIZE = 50;
const MAX_FONT_SIZE = 300;
const FONT_SIZE_STEP = 10;
const MIN_COLUMN_WIDTH = 50;
const MAX_COLUMN_WIDTH = 72;

function clampFontSize(size: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size));
}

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

export function ReaderSettingsForm({
  workId,
  sections,
  value,
  onDone,
  hint = true,
}: ReaderSettingsFormProps): ReactElement {
  const columnWidthId = useId();
  const barLabelId = useId();
  const barHintId = useId();
  const toast = useToast();
  const appSettings = useAppSettings();
  const showVisual = sections.includes('visual');
  const showText = sections.includes('text');
  const { shown, showWhileWriting } = useShownSettings(workId, value);

  // For display only: a stored `double` or `original` stays stored unless the person chooses.
  const visual = supportedVisual(shown.visual);
  const text = shown.text;
  // A work without a choice follows the app; until that is read, nothing is selected.
  const barPosition =
    shown.visual.progressBar ??
    (appSettings === undefined
      ? null
      : (appSettings?.progressBar ?? DEFAULT_APP_SETTINGS.progressBar));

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
    showWhileWriting(
      {
        visual: showVisual ? { ...DEFAULT_READER_SETTINGS.visual } : undefined,
        text: showText ? { ...DEFAULT_READER_SETTINGS.text } : undefined,
      },
      restoreReaderSettings(workId, sections, toast),
    );
  }

  function changeFontSize(delta: number): void {
    saveText({ fontSize: clampFontSize(text.fontSize + delta) });
  }

  return (
    <div className={styles.form}>
      <div className={styles.options}>
        {hint ? (
          <p className={styles.headerHint}>
            {showVisual
              ? READER_CONTROLS_LABELS.settingsSubtitle
              : READER_SETTINGS_LABELS.savedForThisWork}
          </p>
        ) : null}

        {showVisual ? (
          <div className={styles.visual}>
            <div className={styles.card}>
              <div className={styles.row}>
                <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.readingMode}</span>
                <SegmentedControl
                  variant="pill"
                  label={READER_OPTIONS_LABELS.readingMode}
                  options={MODE_OPTIONS}
                  value={visual.mode}
                  onChange={(mode) => saveVisual({ mode })}
                />
              </div>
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
            </div>

            <div className={styles.group}>
              <h3 className={styles.sectionTitle}>{READER_OPTIONS_LABELS.groups.display}</h3>
              <div className={styles.card}>
                <div className={styles.row}>
                  <span className={styles.blockLabel}>{READER_OPTIONS_LABELS.background}</span>
                  <ChoiceRadioGroup
                    variant="samples"
                    label={READER_OPTIONS_LABELS.background}
                    options={BACKGROUND_OPTIONS}
                    value={visual.background}
                    onChange={(background) => saveVisual({ background })}
                  />
                </div>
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
                    {PROGRESS_BAR_LABELS.workHint}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {showText ? (
          <div className={styles.group}>
            <h3 className={styles.groupTitle}>{READER_SETTINGS_LABELS.text}</h3>
            <div className={styles.blocks}>
              <div className={styles.block}>
                <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.theme}</span>
                <ChoiceRadioGroup
                  variant="swatches"
                  label={READER_SETTINGS_LABELS.theme}
                  options={THEME_OPTIONS}
                  value={text.theme}
                  onChange={(theme) => saveText({ theme })}
                />
              </div>

              <div className={styles.block}>
                <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.font}</span>
                <SegmentedControl
                  label={READER_SETTINGS_LABELS.font}
                  options={FONT_OPTIONS}
                  value={text.font}
                  onChange={(font) => saveText({ font })}
                />
              </div>

              <div className={styles.block}>
                <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.fontSize}</span>
                <div
                  className={styles.stepper}
                  role="group"
                  aria-label={READER_SETTINGS_LABELS.fontSize}
                >
                  <button
                    type="button"
                    className={styles.stepperButton}
                    aria-label={READER_SETTINGS_LABELS.fontSizeDecrease}
                    disabled={text.fontSize <= MIN_FONT_SIZE}
                    onClick={() => changeFontSize(-FONT_SIZE_STEP)}
                  >
                    −
                  </button>
                  <span className={styles.monoValue}>{text.fontSize}</span>
                  <button
                    type="button"
                    className={styles.stepperButton}
                    aria-label={READER_SETTINGS_LABELS.fontSizeIncrease}
                    disabled={text.fontSize >= MAX_FONT_SIZE}
                    onClick={() => changeFontSize(FONT_SIZE_STEP)}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className={styles.block}>
                <label htmlFor={columnWidthId} className={styles.blockLabel}>
                  {READER_SETTINGS_LABELS.columnWidth}
                </label>
                <div className={styles.rangeRow}>
                  <input
                    id={columnWidthId}
                    type="range"
                    min={MIN_COLUMN_WIDTH}
                    max={MAX_COLUMN_WIDTH}
                    step={1}
                    value={text.columnWidthCh}
                    className={styles.range}
                    onChange={(event) => saveText({ columnWidthCh: Number(event.target.value) })}
                  />
                  <span className={styles.monoValue}>
                    {READER_SETTINGS_LABELS.columnWidthValue(text.columnWidthCh)}
                  </span>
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
