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
