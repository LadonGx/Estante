import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProgressBarPosition } from '@estante/shared';
import { PROGRESS_BAR_LABELS } from '../../../constants/labels';
import { ProgressBarPicker } from './progress-bar-picker';

afterEach(cleanup);

const ORDER: readonly ProgressBarPosition[] = ['left', 'top', 'right', 'bottom', 'hidden'];

function Controlled({
  initial = 'bottom',
  onChange,
}: {
  initial?: ProgressBarPosition;
  onChange?: (position: ProgressBarPosition) => void;
}) {
  const [value, setValue] = useState<ProgressBarPosition>(initial);
  return (
    <ProgressBarPicker
      label={PROGRESS_BAR_LABELS.title}
      value={value}
      onChange={(position) => {
        onChange?.(position);
        setValue(position);
      }}
    />
  );
}

describe('ProgressBarPicker', () => {
  it('shows the five positions in order with the selected one checked and tabbable', () => {
    render(<Controlled initial="bottom" />);

    const group = screen.getByRole('radiogroup', { name: PROGRESS_BAR_LABELS.title });
    expect(group).toBeInTheDocument();

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(5);
    expect(radios.map((radio) => radio.getAttribute('aria-label'))).toEqual(
      ORDER.map((position) => PROGRESS_BAR_LABELS.positions[position]),
    );
    expect(radios.map((radio) => radio.getAttribute('title'))).toEqual(
      ORDER.map((position) => PROGRESS_BAR_LABELS.positions[position]),
    );
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'false',
      'true',
      'false',
    ]);
    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual([
      '-1',
      '-1',
      '-1',
      '0',
      '-1',
    ]);
  });

  it('selects nothing while the value is not known, and the first option takes the tab', () => {
    render(<ProgressBarPicker label={PROGRESS_BAR_LABELS.title} value={null} onChange={vi.fn()} />);

    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(
      ORDER.map(() => 'false'),
    );
    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual([
      '0',
      '-1',
      '-1',
      '-1',
      '-1',
    ]);
  });

  it('takes its accessible name and description from labelledBy and describedBy', () => {
    render(
      <div>
        <span id="picker-title">{PROGRESS_BAR_LABELS.title}</span>
        <span id="picker-hint">{PROGRESS_BAR_LABELS.appHint}</span>
        <ProgressBarPicker
          labelledBy="picker-title"
          describedBy="picker-hint"
          value="left"
          onChange={vi.fn()}
        />
      </div>,
    );

    const group = screen.getByRole('radiogroup', { name: PROGRESS_BAR_LABELS.title });
    expect(group).toHaveAccessibleDescription(PROGRESS_BAR_LABELS.appHint);
    expect(screen.queryByRole('radiogroup', { name: PROGRESS_BAR_LABELS.appHint })).toBeNull();
    expect(screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions.left })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('calls onChange on click, also when the position is already selected', () => {
    const onChange = vi.fn();
    render(<Controlled initial="bottom" onChange={onChange} />);

    const left = screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions.left });
    fireEvent.click(left);
    expect(onChange).toHaveBeenLastCalledWith('left');
    expect(left).toHaveAttribute('aria-checked', 'true');
    expect(left).toHaveAttribute('tabindex', '0');

    const bottom = screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions.bottom });
    expect(bottom).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(bottom);
    expect(onChange).toHaveBeenLastCalledWith('bottom');
    expect(bottom).toHaveAttribute('aria-checked', 'true');
    expect(left).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(bottom);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenLastCalledWith('bottom');
  });

  it('moves and selects with arrows, Home and End, wrapping around', () => {
    render(<Controlled initial="left" />);

    const [left, top, right, bottom, hidden] = screen.getAllByRole('radio');
    expect([left, top, right, bottom, hidden].every(Boolean)).toBe(true);

    left!.focus();
    fireEvent.keyDown(left!, { key: 'ArrowRight' });
    expect(top).toHaveFocus();
    expect(top).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(top!, { key: 'ArrowDown' });
    expect(right).toHaveFocus();
    expect(right).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(right!, { key: 'ArrowLeft' });
    expect(top).toHaveFocus();
    expect(top).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(top!, { key: 'ArrowUp' });
    expect(left).toHaveFocus();
    expect(left).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(left!, { key: 'ArrowLeft' });
    expect(hidden).toHaveFocus();
    expect(hidden).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(hidden!, { key: 'End' });
    expect(hidden).toHaveFocus();
    fireEvent.keyDown(hidden!, { key: 'Home' });
    expect(left).toHaveFocus();
    expect(left).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(left!, { key: 'End' });
    expect(hidden).toHaveFocus();
    expect(hidden).toHaveAttribute('aria-checked', 'true');
  });

  it('calls onChange with Space and Enter, also on the selected option', () => {
    const onChange = vi.fn();
    render(<Controlled initial="right" onChange={onChange} />);

    const right = screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions.right });
    expect(right).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(right, { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith('right');
    fireEvent.keyDown(right, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('right');
    expect(onChange).toHaveBeenCalledTimes(2);

    const hidden = screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions.hidden });
    hidden.focus();
    fireEvent.keyDown(hidden, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('hidden');
    expect(hidden).toHaveAttribute('aria-checked', 'true');
  });

  it('disables every option and applies the extra class', () => {
    const onChange = vi.fn();
    render(
      <div>
        <ProgressBarPicker
          label={PROGRESS_BAR_LABELS.title}
          value="bottom"
          disabled
          onChange={onChange}
          className="extra"
        />
      </div>,
    );

    const group = screen.getByRole('radiogroup', { name: PROGRESS_BAR_LABELS.title });
    expect(group).toHaveClass('extra');
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).toBeDisabled();
    }
    fireEvent.click(screen.getByRole('radio', { name: PROGRESS_BAR_LABELS.positions.left }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
