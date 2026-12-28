import type { ButtonHTMLAttributes, ReactElement, ReactNode, Ref } from 'react';
import styles from './icon-button.module.css';

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

export function IconButton({
  label,
  children,
  type = 'button',
  className,
  ref,
  ...props
}: IconButtonProps): ReactElement {
  const classes = [styles.iconButton, className].filter(Boolean).join(' ');

  return (
    <button ref={ref} {...props} type={type} className={classes} aria-label={label} title={label}>
      {children}
    </button>
  );
}
