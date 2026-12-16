import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProgressBar } from './progress-bar';

describe('ProgressBar', () => {
  it('exposes progressbar role, label, bounds, and rounded percentage', () => {
    render(<ProgressBar value={0.456} label="Progresso de leitura" />);

    const bar = screen.getByRole('progressbar', { name: 'Progresso de leitura' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '46');
  });

  it('clamps values below 0 and above 1', () => {
    const { rerender } = render(<ProgressBar value={-0.3} label="Progresso" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');

    rerender(<ProgressBar value={1.8} label="Progresso" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });
});
