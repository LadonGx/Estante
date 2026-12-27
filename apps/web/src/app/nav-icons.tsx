import type { ReactElement } from 'react';
import type { IconProps } from '../ui';

/** Plus icon used by the Importar navigation entry across top bar, sidebar and bottom bar. */
export function IconPlus({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}
