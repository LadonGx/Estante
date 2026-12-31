/** The switch and slider rows of the reader options. */
import { useId } from 'react';
import type { CSSProperties, KeyboardEvent, ReactElement } from 'react';
import styles from './reader-settings-form.module.css';

export interface SwitchRowProps {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function SwitchRow({ title, hint, checked, onChange }: SwitchRowProps): ReactElement {
  const titleId = useId();
  const hintId = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={titleId}
      aria-describedby={hintId}
      className={`${styles.row} ${styles.switchRow}`}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.switchText}>
        <span id={titleId} className={styles.blockLabel}>
          {title}
        </span>
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      </span>
      <span className={styles.switchTrack} aria-hidden="true">
        <span className={styles.switchKnob} />
      </span>
    </button>
  );
}

/** The keys a slider uses by itself. */
const SLIDER_KEYS: ReadonlySet<string> = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

/**
 * The reader listens on the window: with a panel open it cancels the keys that would scroll the page,
 * which would also stop the slider from moving.
 */
function keepSliderKeys(event: KeyboardEvent<HTMLInputElement>): void {
  // Space means nothing to a slider: left alone, the browser would scroll the pages behind, and
  // that counts as reading them.
  if (event.key === ' ') event.preventDefault();
  if (SLIDER_KEYS.has(event.key) || event.key === ' ') event.stopPropagation();
}

export interface SliderRowProps {
  title: string;
  /** An element read before the title, where another slider has the same one. */
  titlePrefixId?: string;
  /** The text on the right, also read as the value of the slider. */
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}

export function SliderRow({
  title,
  titlePrefixId,
  valueText,
  value,
  min,
  max,
  step,
  onChange,
}: SliderRowProps): ReactElement {
  const titleId = useId();
  const filled = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  return (
    <div className={`${styles.row} ${styles.sliderRow}`}>
      <div className={styles.rowHeader}>
        <span id={titleId} className={styles.blockLabel}>
          {title}
        </span>
        <span className={styles.rowValue}>{valueText}</span>
      </div>
      <input
        type="range"
        className={styles.slider}
        aria-labelledby={titlePrefixId === undefined ? titleId : `${titlePrefixId} ${titleId}`}
        aria-valuetext={valueText}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--filled': `${filled}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
        onKeyDown={keepSliderKeys}
      />
    </div>
  );
}
