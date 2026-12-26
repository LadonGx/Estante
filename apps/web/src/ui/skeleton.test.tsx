import { StrictMode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Skeleton, SkeletonScreen } from './index';

afterEach(() => {
  vi.useRealTimers();
});

describe('Skeleton', () => {
  it('is hidden from assistive technology and takes its size from the props', () => {
    const { container } = render(<Skeleton width={120} height="2em" radius={16} className="x" />);
    const block = container.firstElementChild;

    expect(block).toHaveAttribute('aria-hidden', 'true');
    expect(block).toHaveClass('x');
    expect(block?.getAttribute('style')).toBe('width: 120px; height: 2em; border-radius: 16px;');
  });

  it('lets `style` win over the size props', () => {
    const { container } = render(<Skeleton width={10} style={{ width: 20 }} />);

    expect(container.firstElementChild).toHaveStyle({ width: '20px' });
  });
});

describe('SkeletonScreen', () => {
  it('is busy and fills an already mounted status with the label', () => {
    vi.useFakeTimers();
    const { container } = render(
      <StrictMode>
        <SkeletonScreen label="Carregando a Biblioteca" className="grid">
          <Skeleton />
        </SkeletonScreen>
      </StrictMode>,
    );

    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    expect(container.firstElementChild).toHaveClass('grid');
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    expect(status).toHaveClass('visually-hidden');

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('Carregando a Biblioteca');
  });
});
