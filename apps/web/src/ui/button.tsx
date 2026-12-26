import type { ButtonHTMLAttributes, MouseEvent, ReactElement } from 'react';
import styles from './button.module.css';
import { IconSpinner } from './icons';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';
export type ButtonSize = 'sm' | 'md';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * The action is running: spinner, same width, clicks and form submits are ignored.
   * The button stays focusable, so do not also pass `disabled` for the same reason.
   */
  busy?: boolean;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className,
  busy,
  onClick,
  children,
  ...props
}: ButtonProps): ReactElement {
  const classes = [styles.button, styles[variant], styles[size], busy && styles.busy, className]
    .filter(Boolean)
    .join(' ');

  // Enter, Space and implicit form submission all arrive here as a click.
  function handleClick(event: MouseEvent<HTMLButtonElement>): void {
    if (busy) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onClick?.(event);
  }

  return (
    <button
      type={type}
      className={classes}
      {...props}
      aria-busy={busy || props['aria-busy']}
      aria-disabled={busy || props['aria-disabled']}
      onClick={handleClick}
    >
      {busy === undefined ? (
        children
      ) : (
        <>
          <span className={busy ? styles.busyContent : styles.idleContent}>{children}</span>
          {busy ? <IconSpinner size={18} className={styles.spinner} /> : null}
        </>
      )}
    </button>
  );
}
