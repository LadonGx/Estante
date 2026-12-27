import type { ReactElement, SVGProps } from 'react';

export type LibraryIconProps = SVGProps<SVGSVGElement> & {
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

export function IconMoreVertical({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <circle cx="12" cy="5.5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18.5" r="1.25" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconPlay({ size = 16, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M7.5 5.25L18.5 12L7.5 18.75V5.25Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconChevronLeft({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M14.5 6L8.5 12L14.5 18" />
    </svg>
  );
}

export function IconChevronRight({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M9.5 6L15.5 12L9.5 18" />
    </svg>
  );
}

export function IconSliders({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M4 8h9M17.5 8H20M4 16h2.5M11 16h9" />
      <circle cx="15" cy="8" r="2.25" />
      <circle cx="8.75" cy="16" r="2.25" />
    </svg>
  );
}

export function IconDensityComfortable({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <rect x="4" y="5" width="6.5" height="14" rx="1.5" />
      <rect x="13.5" y="5" width="6.5" height="14" rx="1.5" />
    </svg>
  );
}

export function IconDensityCompact({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <rect x="5" y="5" width="4.5" height="5" rx="1" />
      <rect x="14.5" y="5" width="4.5" height="5" rx="1" />
      <rect x="5" y="14" width="4.5" height="5" rx="1" />
      <rect x="14.5" y="14" width="4.5" height="5" rx="1" />
    </svg>
  );
}

export function IconDensityList({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M5 7h14M5 12h14M5 17h14" />
    </svg>
  );
}

export function IconBookmark({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M7 4.5h10v15l-5-3.5-5 3.5v-15Z" />
    </svg>
  );
}

export function IconPencil({ size = 18, ...props }: LibraryIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M15.5 5.5l3 3L9 18l-4 1 1-4 9.5-9.5Z" />
    </svg>
  );
}
