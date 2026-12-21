import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UNSUPPORTED_BROWSER_LABELS } from '../constants/labels';
import { UnsupportedBrowser } from './unsupported-browser';

describe('UnsupportedBrowser', () => {
  it('shows only the notice, without navigation or actions', () => {
    const { container } = render(<UnsupportedBrowser />);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByText(UNSUPPORTED_BROWSER_LABELS.message)).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
