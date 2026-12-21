import type { ReactElement, SVGProps } from 'react';

export type EpubHudIconProps = SVGProps<SVGSVGElement> & {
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

export function IconToc({ size = 20, ...props }: EpubHudIconProps): ReactElement {
  return (
    <svg {...createBaseProps(size, props)}>
      <path d="M4.5 6.5h15" />
      <path d="M6.5 10v7.5" />
      <path d="M10 12h9.5" />
      <path d="M10 17.5h9.5" />
    </svg>
  );
}
