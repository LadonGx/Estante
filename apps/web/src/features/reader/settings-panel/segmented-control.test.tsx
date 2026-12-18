import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SegmentedControl } from './segmented-control';

const OPTIONS = [
  { value: 'all', label: 'Todos' },
  { value: 'unread', label: 'Não lidos' },
  { value: 'read', label: 'Lidos' },
] as const;

type Filter = (typeof OPTIONS)[number]['value'];

function ControlledControl({ initial = 'all' as Filter }: { initial?: Filter }) {
  const [value, setValue] = useState<Filter>(initial);
  return (
    <SegmentedControl
      label="Filtrar arquivos"
      options={[...OPTIONS]}
      value={value}
      onChange={setValue}
    />
  );
}

describe('SegmentedControl', () => {
  it('exposes radiogroup semantics with roving tabindex', () => {
    render(<ControlledControl initial="unread" />);

    expect(screen.getByRole('radiogroup', { name: 'Filtrar arquivos' })).toBeInTheDocument();

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
    expect(radios[0]).toHaveAttribute('tabindex', '-1');
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('tabindex', '0');
    expect(radios[2]).toHaveAttribute('aria-checked', 'false');
    expect(radios[2]).toHaveAttribute('tabindex', '-1');
  });

  it('selects on click and keeps only the selected option tabbable', () => {
    render(<ControlledControl />);

    const radios = screen.getAllByRole('radio');
    fireEvent.click(radios[1]!);

    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('tabindex', '0');
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
    expect(radios[0]).toHaveAttribute('tabindex', '-1');
  });

  it('moves and selects with all four arrow keys, Home and End, wrapping around', () => {
    render(<ControlledControl />);

    const [all, unread, read] = screen.getAllByRole('radio');
    expect(all).toBeDefined();
    expect(unread).toBeDefined();
    expect(read).toBeDefined();

    all!.focus();
    fireEvent.keyDown(all!, { key: 'ArrowRight' });
    expect(unread).toHaveFocus();
    expect(unread).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(unread!, { key: 'ArrowDown' });
    expect(read).toHaveFocus();
    expect(read).toHaveAttribute('aria-checked', 'true');

    // Wrap from last to first.
    fireEvent.keyDown(read!, { key: 'ArrowRight' });
    expect(all).toHaveFocus();
    expect(all).toHaveAttribute('aria-checked', 'true');

    // Wrap from first to last.
    fireEvent.keyDown(all!, { key: 'ArrowLeft' });
    expect(read).toHaveFocus();
    expect(read).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(read!, { key: 'ArrowUp' });
    expect(unread).toHaveFocus();
    expect(unread).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(unread!, { key: 'Home' });
    expect(all).toHaveFocus();
    expect(all).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(all!, { key: 'End' });
    expect(read).toHaveFocus();
    expect(read).toHaveAttribute('aria-checked', 'true');
  });
});
