import type { ReactElement, SVGProps } from 'react';

export type HudIconProps = SVGProps<SVGSVGElement> & {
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

export function IconChevronLeft({ size = 20, ...props }: HudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M14.75 6.5L9.25 12l5.5 5.5" />
    </svg>
  );
}

export function IconChevronRight({ size = 20, ...props }: HudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M9.25 6.5L14.75 12l-5.5 5.5" />
    </svg>
  );
}

export function IconList({ size = 20, ...props }: HudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M8.5 6.5h11" />
      <path d="M8.5 12h11" />
      <path d="M8.5 17.5h11" />
      <circle cx="4.75" cy="6.5" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="4.75" cy="12" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="4.75" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconFullscreenEnter({ size = 20, ...props }: HudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M4.5 9V5.5a1 1 0 0 1 1-1H9" />
      <path d="M15 4.5h3.5a1 1 0 0 1 1 1V9" />
      <path d="M19.5 15v3.5a1 1 0 0 1-1 1H15" />
      <path d="M9 19.5H5.5a1 1 0 0 1-1-1V15" />
    </svg>
  );
}

export function IconFullscreenExit({ size = 20, ...props }: HudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M9 4.5V8a1 1 0 0 1-1 1H4.5" />
      <path d="M15 4.5V8a1 1 0 0 0 1 1h3.5" />
      <path d="M19.5 15H16a1 1 0 0 0-1 1v3.5" />
      <path d="M4.5 15H8a1 1 0 0 1 1 1v3.5" />
    </svg>
  );
}

export function IconQuestionCircle({ size = 20, ...props }: HudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.35a2.5 2.5 0 0 1 4.8.85c0 1.45-2.4 1.85-2.4 3.2" />
      <circle cx="12" cy="16.5" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}
