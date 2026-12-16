import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react';
import styles from './icon-button.module.css';

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
};

export function IconButton({
  label,
  children,
  type = 'button',
  className,
  ...props
}: IconButtonProps): ReactElement {
  const classes = [styles.iconButton, className].filter(Boolean).join(' ');

  return (
    <button {...props} type={type} className={classes} aria-label={label} title={label}>
      {children}
    </button>
  );
}
