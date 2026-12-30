import { useRef } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import type { ProgressBarPosition } from '@estante/shared';
import { PROGRESS_BAR_LABELS } from '../../../constants/labels';
import styles from './progress-bar-picker.module.css';

export interface ProgressBarPickerProps {
  /** Accessible name of the group (or `labelledBy`). */
  labelledBy?: string;
  label?: string;
  describedBy?: string;
  /** `null` while the position is not known yet: nothing is selected. */
  value: ProgressBarPosition | null;
  disabled?: boolean;
  /** Called on every choice, also when it is the value already shown. */
  onChange(position: ProgressBarPosition): void;
  className?: string;
}

const POSITIONS: readonly ProgressBarPosition[] = ['left', 'top', 'right', 'bottom', 'hidden'];

function PositionIcon({ position }: { position: ProgressBarPosition }): ReactElement {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      {position === 'left' ? (
        <rect x="6.5" y="7.5" width="2.6" height="9" rx="1.3" fill="currentColor" stroke="none" />
      ) : null}
      {position === 'top' ? (
        <rect x="7.5" y="6.5" width="9" height="2.6" rx="1.3" fill="currentColor" stroke="none" />
      ) : null}
      {position === 'right' ? (
        <rect x="14.9" y="7.5" width="2.6" height="9" rx="1.3" fill="currentColor" stroke="none" />
      ) : null}
      {position === 'bottom' ? (
        <rect x="7.5" y="14.9" width="9" height="2.6" rx="1.3" fill="currentColor" stroke="none" />
      ) : null}
      {position === 'hidden' ? <path d="M6.25 6.25l11.5 11.5" /> : null}
    </svg>
  );
}

export function ProgressBarPicker({
  labelledBy,
  label,
  describedBy,
  value,
  disabled = false,
  onChange,
  className,
}: ProgressBarPickerProps): ReactElement {
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = POSITIONS.findIndex((position) => position === value);

  function choose(index: number): void {
    const position = POSITIONS[index];
    if (position !== undefined) onChange(position);
  }

  function focusAndChoose(index: number): void {
    choose(index);
    optionRefs.current[index]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        focusAndChoose((index + 1) % POSITIONS.length);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        focusAndChoose((index - 1 + POSITIONS.length) % POSITIONS.length);
        break;
      case 'Home':
        event.preventDefault();
        focusAndChoose(0);
        break;
      case 'End':
        event.preventDefault();
        focusAndChoose(POSITIONS.length - 1);
        break;
      case ' ':
      case 'Enter':
        event.preventDefault();
        choose(index);
        break;
      default:
        break;
    }
  }

  const rootClassName = [styles.root, disabled ? styles.disabled : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      role="radiogroup"
      aria-label={labelledBy === undefined ? label : undefined}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={rootClassName}
    >
      {POSITIONS.map((position, index) => {
        const name = PROGRESS_BAR_LABELS.positions[position];
        const isSelected = position === value;
        const isTabbable = isSelected || (selectedIndex === -1 && index === 0);

        return (
          <button
            key={position}
            ref={(element) => {
              optionRefs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-label={name}
            aria-checked={isSelected}
            title={name}
            tabIndex={isTabbable ? 0 : -1}
            disabled={disabled}
            className={isSelected ? `${styles.option} ${styles.selected}` : styles.option}
            onClick={() => onChange(position)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <PositionIcon position={position} />
          </button>
        );
      })}
    </div>
  );
}
