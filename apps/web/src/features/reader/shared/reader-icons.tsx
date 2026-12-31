import type { ReactElement, SVGProps } from 'react';

export type ReaderIconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

function baseProps(size: number, props: SVGProps<SVGSVGElement>): SVGProps<SVGSVGElement> {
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

export function IconChevronLeft({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M14.75 6.5L9.25 12l5.5 5.5" />
    </svg>
  );
}

export function IconChevronRight({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M9.25 6.5L14.75 12l-5.5 5.5" />
    </svg>
  );
}

export function IconList({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M8.5 6.5h11" />
      <path d="M8.5 12h11" />
      <path d="M8.5 17.5h11" />
      <circle cx="4.75" cy="6.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="4.75" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="4.75" cy="17.5" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconContents({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M5.5 6.5h13" />
      <path d="M5.5 12h8" />
      <path d="M5.5 17.5h11" />
    </svg>
  );
}

export function IconSinglePage({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="6" y="4" width="12" height="16" rx="2" />
    </svg>
  );
}

export function IconDoublePage({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3.5" y="5" width="7.5" height="14" rx="1.5" />
      <rect x="13" y="5" width="7.5" height="14" rx="1.5" />
    </svg>
  );
}

export function IconPlay({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M8.5 6.2v11.6a.8.8 0 0 0 1.2.7l9.1-5.8a.8.8 0 0 0 0-1.4L9.7 5.5a.8.8 0 0 0-1.2.7z" />
    </svg>
  );
}

export function IconPause({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M9 5.5v13" />
      <path d="M15 5.5v13" />
    </svg>
  );
}

export function IconLongStrip({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="6" y="3.5" width="12" height="7" rx="1.5" />
      <rect x="6" y="13.5" width="12" height="7" rx="1.5" />
    </svg>
  );
}

export function IconFullscreenEnter({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4.5 9V5.5a1 1 0 0 1 1-1H9" />
      <path d="M15 4.5h3.5a1 1 0 0 1 1 1V9" />
      <path d="M19.5 15v3.5a1 1 0 0 1-1 1H15" />
      <path d="M9 19.5H5.5a1 1 0 0 1-1-1V15" />
    </svg>
  );
}

export function IconFullscreenExit({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M9 4.5V8a1 1 0 0 1-1 1H4.5" />
      <path d="M15 4.5V8a1 1 0 0 0 1 1h3.5" />
      <path d="M19.5 15H16a1 1 0 0 0-1 1v3.5" />
      <path d="M4.5 15H8a1 1 0 0 1 1 1v3.5" />
    </svg>
  );
}

export function IconSliders({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4 7h6" />
      <path d="M14 7h6" />
      <circle cx="12" cy="7" r="2" />
      <path d="M4 17h10" />
      <path d="M18 17h2" />
      <circle cx="16" cy="17" r="2" />
    </svg>
  );
}

export function IconKeyboard({ size = 20, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3.5" y="6" width="17" height="12" rx="2.2" />
      <path d="M7 10h.01" />
      <path d="M10.5 10h.01" />
      <path d="M14 10h.01" />
      <path d="M17 10h.01" />
      <path d="M8.5 14h7" />
    </svg>
  );
}

export function IconCheck({ size = 18, ...props }: ReaderIconProps): ReactElement {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
