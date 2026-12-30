import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReaderControlsFrame } from './reader-controls-frame';

const frame = (visible: boolean) => (
  <ReaderControlsFrame visible={visible} bar={<button>barra</button>}>
    <button>ferramenta</button>
  </ReaderControlsFrame>
);

describe('ReaderControlsFrame', () => {
  it('hides the controls, inert, and drops their focus; the bar stays', () => {
    const { rerender } = render(frame(true));
    const tool = screen.getByRole('button', { name: 'ferramenta' });
    const layer = screen.getByTestId('reader-controls');
    expect(layer).toHaveAttribute('aria-hidden', 'false');
    expect(layer.parentElement).toHaveAttribute('data-reader-chrome', 'true');
    tool.focus();

    rerender(frame(false));

    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer).toHaveAttribute('inert');
    expect(tool).not.toHaveFocus();
    expect(layer).not.toContainElement(screen.getByRole('button', { name: 'barra' }));
  });
});
