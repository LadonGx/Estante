import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { DEFAULT_READER_SETTINGS, effectiveDirection, type WorkKind } from '@estante/shared';
import { FEEDBACK_LABELS, READER_SETTINGS_LABELS } from '../../../constants/labels';
import { readerSettingsRepo, type ReaderSettingsValues } from '../../../data/repos';
import { Button, useToast, type ToastContextValue } from '../../../ui';
import { isQuotaError } from '../quota-error';
import { SegmentedControl, type SegmentedOption } from './segmented-control';
import styles from './reader-settings-form.module.css';

export type ReaderSettingsSection = 'visual' | 'text';

export interface ReaderSettingsFormProps {
  workId: string;
  kind: WorkKind;
  sections: ReaderSettingsSection[];
  value: ReaderSettingsValues;
}

type Visual = ReaderSettingsValues['visual'];
type Text = ReaderSettingsValues['text'];
type DirectionChoice = 'default' | 'rtl' | 'ltr';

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
  variant: 'cards' | 'swatches';
}

/** Radio group rendered as cards (direction) or color swatches (backgrounds/themes). */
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

  const groupClassName = variant === 'cards' ? styles.radioCards : styles.swatches;
  const optionClassName = variant === 'cards' ? styles.radioCard : styles.swatch;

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
            {variant === 'cards' ? (
              <>
                <span className={styles.radioDot} aria-hidden="true" />
                <span>{option.label}</span>
              </>
            ) : (
              <>
                <span
                  className={`${styles.swatchDot} ${option.dotClassName ?? ''}`.trim()}
                  aria-hidden="true"
                />
                <span>{option.label}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

const MODE_OPTIONS: SegmentedOption<Visual['mode']>[] = [
  { value: 'single', label: READER_SETTINGS_LABELS.readingModeSingle },
  { value: 'longStrip', label: READER_SETTINGS_LABELS.readingModeLongStrip },
];

const FIT_OPTIONS: SegmentedOption<Visual['fit']>[] = [
  { value: 'screen', label: READER_SETTINGS_LABELS.fitScreen },
  { value: 'width', label: READER_SETTINGS_LABELS.fitWidth },
];

const BACKGROUND_OPTIONS: ChoiceOption<Visual['background']>[] = [
  {
    value: 'default',
    label: READER_SETTINGS_LABELS.backgroundDefault,
    dotClassName: styles.dotDefault,
  },
  { value: 'oled', label: READER_SETTINGS_LABELS.backgroundOled, dotClassName: styles.dotOled },
  { value: 'white', label: READER_SETTINGS_LABELS.backgroundWhite, dotClassName: styles.dotWhite },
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

function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (!Object.is(a[key as keyof T], b[key as keyof T])) return false;
  }
  return true;
}

function sameReaderSettings(a: ReaderSettingsValues, b: ReaderSettingsValues): boolean {
  return sameFields(a.visual, b.visual) && sameFields(a.text, b.text);
}

function clampFontSize(size: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size));
}

/** Order of the saves of each work: only the outcome of the newest one reaches the person. */
const latestSaves = new Map<string, number>();

/**
 * Saves one work's reader settings. A failure shows a toast whose retry writes the same values,
 * also after the form is gone; a newer save that works closes it. Resolves `false` when it failed
 * and no newer save took its place.
 */
async function writeReaderSettings(
  workId: string,
  values: ReaderSettingsValues,
  toast: ToastContextValue,
): Promise<boolean> {
  const order = (latestSaves.get(workId) ?? 0) + 1;
  latestSaves.set(workId, order);
  const key = `reader-settings:${workId}`;
  try {
    await readerSettingsRepo.save(workId, {
      visual: { ...values.visual },
      text: { ...values.text },
    });
    if (latestSaves.get(workId) === order) toast.dismiss(key);
    return true;
  } catch (error) {
    console.error('Could not save reader settings', error);
    // The form already shows the values of the newer save, which carry this change too.
    if (latestSaves.get(workId) !== order) return true;
    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.readerSettingsFailed,
      description: isQuotaError(error) ? FEEDBACK_LABELS.noSpace : undefined,
      action: {
        label: FEEDBACK_LABELS.retry,
        onClick: () => void writeReaderSettings(workId, values, toast),
      },
    });
    return false;
  }
}

export function ReaderSettingsForm({
  workId,
  kind,
  sections,
  value,
}: ReaderSettingsFormProps): ReactElement {
  const columnWidthId = useId();
  const toast = useToast();
  const showVisual = sections.includes('visual');
  const showText = sections.includes('text');

  // Optimistic local copy so rapid changes build on each other before the live query re-reads
  // the DB. `pending` is the last object this form saved: until `value` comes back equal to it,
  // a new `value` is an emission from an earlier save and must not reset the local copy.
  // While it is open, the form is the only writer of this work's reader settings.
  const [current, setCurrent] = useState<ReaderSettingsValues>(value);
  const [previousValue, setPreviousValue] = useState<ReaderSettingsValues>(value);
  const [previousWorkId, setPreviousWorkId] = useState(workId);
  const [pending, setPending] = useState<ReaderSettingsValues | null>(null);
  const [resync, setResync] = useState(false);
  if (workId !== previousWorkId) {
    setPreviousWorkId(workId);
    setPreviousValue(value);
    setPending(null);
    setCurrent(value);
  } else if (value !== previousValue || resync) {
    setPreviousValue(value);
    setResync(false);
    if (resync || pending === null) {
      setCurrent(value);
    } else if (sameReaderSettings(value, pending)) {
      setPending(null);
      setCurrent(value);
    }
  }

  function save(next: ReaderSettingsValues): void {
    setCurrent(next);
    setPending(next);
    void writeReaderSettings(workId, next, toast).then((saved) => {
      if (saved) return;
      // Nothing more will come back for this save: show what is stored again.
      setPending(null);
      setResync(true);
    });
  }

  function saveVisual(patch: Partial<Visual>): void {
    save({ visual: { ...current.visual, ...patch }, text: current.text });
  }

  function saveText(patch: Partial<Text>): void {
    save({ visual: current.visual, text: { ...current.text, ...patch } });
  }

  function restoreDefaults(): void {
    save({
      visual: showVisual ? { ...DEFAULT_READER_SETTINGS.visual } : current.visual,
      text: showText ? { ...DEFAULT_READER_SETTINGS.text } : current.text,
    });
  }

  const resolvedDirection = effectiveDirection({ visual: { direction: null } }, kind);
  const directionOptions: ChoiceOption<DirectionChoice>[] = [
    {
      value: 'default',
      label: READER_SETTINGS_LABELS.directionKindDefault(
        resolvedDirection === 'rtl' ? 'RTL' : 'LTR',
      ),
    },
    { value: 'rtl', label: READER_SETTINGS_LABELS.directionRtl },
    { value: 'ltr', label: READER_SETTINGS_LABELS.directionLtr },
  ];
  const directionChoice: DirectionChoice = current.visual.direction ?? 'default';

  function handleDirectionChange(choice: DirectionChoice): void {
    saveVisual({ direction: choice === 'default' ? null : choice });
  }

  function changeFontSize(delta: number): void {
    saveText({ fontSize: clampFontSize(current.text.fontSize + delta) });
  }

  return (
    <div className={styles.form}>
      <p className={styles.headerHint}>{READER_SETTINGS_LABELS.savedForThisWork}</p>

      {showVisual ? (
        <div className={styles.group}>
          <h3 className={styles.groupTitle}>{READER_SETTINGS_LABELS.layout}</h3>
          <div className={styles.blocks}>
            <div className={styles.block}>
              <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.readingMode}</span>
              <SegmentedControl
                label={READER_SETTINGS_LABELS.readingMode}
                options={MODE_OPTIONS}
                value={current.visual.mode}
                onChange={(mode) => saveVisual({ mode })}
              />
            </div>

            <div className={styles.block}>
              <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.direction}</span>
              <ChoiceRadioGroup
                variant="cards"
                label={READER_SETTINGS_LABELS.direction}
                options={directionOptions}
                value={directionChoice}
                onChange={handleDirectionChange}
              />
              <p className={styles.hint}>{READER_SETTINGS_LABELS.directionHint}</p>
            </div>

            <div className={styles.block}>
              <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.imageSize}</span>
              <SegmentedControl
                label={READER_SETTINGS_LABELS.imageSize}
                options={FIT_OPTIONS}
                value={current.visual.fit}
                onChange={(fit) => saveVisual({ fit })}
              />
            </div>
          </div>

          <h3 className={styles.groupTitle}>{READER_SETTINGS_LABELS.display}</h3>
          <div className={styles.blocks}>
            <div className={styles.block}>
              <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.readerBackground}</span>
              <ChoiceRadioGroup
                variant="swatches"
                label={READER_SETTINGS_LABELS.readerBackground}
                options={BACKGROUND_OPTIONS}
                value={current.visual.background}
                onChange={(background) => saveVisual({ background })}
              />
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
                value={current.text.theme}
                onChange={(theme) => saveText({ theme })}
              />
            </div>

            <div className={styles.block}>
              <span className={styles.blockLabel}>{READER_SETTINGS_LABELS.font}</span>
              <SegmentedControl
                label={READER_SETTINGS_LABELS.font}
                options={FONT_OPTIONS}
                value={current.text.font}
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
                  disabled={current.text.fontSize <= MIN_FONT_SIZE}
                  onClick={() => changeFontSize(-FONT_SIZE_STEP)}
                >
                  −
                </button>
                <span className={styles.monoValue}>{current.text.fontSize}</span>
                <button
                  type="button"
                  className={styles.stepperButton}
                  aria-label={READER_SETTINGS_LABELS.fontSizeIncrease}
                  disabled={current.text.fontSize >= MAX_FONT_SIZE}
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
                  value={current.text.columnWidthCh}
                  className={styles.range}
                  onChange={(event) => saveText({ columnWidthCh: Number(event.target.value) })}
                />
                <span className={styles.monoValue}>
                  {READER_SETTINGS_LABELS.columnWidthValue(current.text.columnWidthCh)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <footer className={styles.footer}>
        <Button variant="ghost" onClick={restoreDefaults}>
          {READER_SETTINGS_LABELS.restoreDefaults}
        </Button>
      </footer>
    </div>
  );
}
