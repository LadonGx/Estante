import { useRef } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import styles from './segmented-control.module.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Shown where the panel is narrow; the accessible name stays `label`. */
  shortLabel?: string;
  className?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** Accessible group name. */
  label: string;
  describedBy?: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  /** `pill`: the full-width pill of the reader options, filled on the selected one. */
  variant?: 'default' | 'pill';
}

export function SegmentedControl<T extends string>({
  label,
  describedBy,
  options,
  value,
  onChange,
  size = 'md',
  variant = 'default',
}: SegmentedControlProps<T>): ReactElement {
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

  const rootClassName = [styles.root, styles[size], variant === 'pill' ? styles.pill : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={rootClassName}
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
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
            aria-label={option.shortLabel === undefined ? undefined : option.label}
            tabIndex={isTabbable ? 0 : -1}
            className={[styles.option, isSelected ? styles.selected : undefined, option.className]
              .filter(Boolean)
              .join(' ')}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {option.shortLabel === undefined ? (
              option.label
            ) : (
              <>
                <span className={styles.long}>{option.label}</span>
                <span className={styles.short}>{option.shortLabel}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
