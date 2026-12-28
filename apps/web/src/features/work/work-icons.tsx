import type { ReactElement, SVGProps } from 'react';

export type WorkIconProps = SVGProps<SVGSVGElement> & {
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

export function IconChevronLeft({ size = 18, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M14.75 6.25L9 12l5.75 5.75" />
    </svg>
  );
}

export function IconEdit({ size = 20, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M16.5 4.5a2.12 2.12 0 0 1 3 3L8.25 18.75 4 20l1.25-4.25L16.5 4.5Z" />
    </svg>
  );
}

export function IconSliders({ size = 20, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M4 7h7" />
      <path d="M15 7h5" />
      <circle cx="13" cy="7" r="2" />
      <path d="M4 12h2.5" />
      <path d="M10.5 12H20" />
      <circle cx="8.5" cy="12" r="2" />
      <path d="M4 17h8.5" />
      <path d="M16.5 17H20" />
      <circle cx="14.5" cy="17" r="2" />
    </svg>
  );
}

export function IconBookmark({ size = 20, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M6.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v15.5L12 16.5l-5.5 3.5z" />
    </svg>
  );
}

export function IconSort({ size = 20, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M8 19V5" />
      <path d="M4.75 8.25L8 5l3.25 3.25" />
      <path d="M16 5v14" />
      <path d="M12.75 15.75L16 19l3.25-3.25" />
    </svg>
  );
}

export function IconCheck({ size = 20, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconReread({ size = 20, ...props }: WorkIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4.5V9h-4.5" />
    </svg>
  );
}

export { IconMoreVertical, IconPlay } from '../library/library-icons';
