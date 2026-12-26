import type { ReactElement, SVGProps } from 'react';

export type IconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

function createBaseProps(size: number, props: SVGProps<SVGSVGElement>): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: 'false',
    ...props,
  };
}

export function IconSettings({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <circle cx="12" cy="12" r="3.25" />
      <path d="M12 2.75v2.25" />
      <path d="M12 19v2.25" />
      <path d="M2.75 12H5" />
      <path d="M19 12h2.25" />
      <path d="M5.46 5.46l1.6 1.6" />
      <path d="M16.94 16.94l1.6 1.6" />
      <path d="M18.54 5.46l-1.6 1.6" />
      <path d="M7.06 16.94l-1.6 1.6" />
      <circle cx="12" cy="12" r="7" />
    </svg>
  );
}

export function IconSearch({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <circle cx="10.75" cy="10.75" r="6.75" />
      <path d="M15.75 15.75L20.5 20.5" />
    </svg>
  );
}

export function IconChevronDown({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M6.5 9.25L12 14.75l5.5-5.5" />
    </svg>
  );
}

export function IconLibrary({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M3.5 19.5h17" />
      <rect x="4.5" y="5.5" width="3.5" height="11.5" rx="0.75" />
      <rect x="10" y="4" width="3.5" height="13" rx="0.75" />
      <path d="M15.5 6.5l3.25-.75 1.75 10.5-3.25.75z" />
    </svg>
  );
}

export function IconSparkle({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M12 3.25l1.95 5.8 5.8 1.95-5.8 1.95L12 18.75l-1.95-5.8-5.8-1.95 5.8-1.95z" />
      <path d="M18.5 3.75v2.5" />
      <path d="M17.25 5h2.5" />
    </svg>
  );
}

export function IconHistory({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M4.25 12a7.75 7.75 0 1 0 2.25-5.48" />
      <path d="M4 4.25v3.5h3.5" />
      <path d="M12 7.75V12l3 2" />
    </svg>
  );
}

export function IconImport({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M12 3.75v10.5" />
      <path d="M8.25 10.75L12 14.5l3.75-3.75" />
      <path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3" />
    </svg>
  );
}

export function IconBook({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M12 6.25c-1.85-1.45-4.35-1.95-7.5-1.75v12.75c3.15-.2 5.65.3 7.5 1.75" />
      <path d="M12 6.25c1.85-1.45 4.35-1.95 7.5-1.75v12.75c-3.15-.2-5.65.3-7.5 1.75" />
      <path d="M12 6.25V19" />
    </svg>
  );
}

export function IconClose({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M6.25 6.25l11.5 11.5" />
      <path d="M17.75 6.25l-11.5 11.5" />
    </svg>
  );
}

export function IconCheck({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconAlert({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M12 7.75v5" />
      <path d="M12 16.25h.01" />
    </svg>
  );
}

export function IconInfo({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M12 11.25v5" />
      <path d="M12 7.75h.01" />
    </svg>
  );
}

/** An open arc; the caller spins it, and it still reads as "working" when it does not move. */
export function IconSpinner({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M12 3.75a8.25 8.25 0 1 0 8.25 8.25" />
    </svg>
  );
}

export function IconImage({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="3" />
      <circle cx="9" cy="9" r="1.5" />
      <path d="M4.5 17.5l5-5 3.5 3.5 2.5-2.5 4.5 4.5" />
    </svg>
  );
}

export function IconLock({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <rect x="4.75" y="10.25" width="14.5" height="10" rx="2.5" />
      <path d="M8 10.25V7.75a4 4 0 0 1 8 0v2.5" />
    </svg>
  );
}

export function IconArrowLeft({ size = 20, ...props }: IconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M19 12H5" />
      <path d="M10.75 6.25L5 12l5.75 5.75" />
    </svg>
  );
}
