import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProgressBarPosition } from '@estante/shared';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { ReaderProgressBar, type ReaderProgressBarProps } from './progress-bar';

const VISIBLE_POSITIONS = ['left', 'top', 'right', 'bottom'] as const;
const ALL_POSITIONS = ['left', 'top', 'right', 'bottom', 'hidden'] as const;

function makeRect(rect: Partial<DOMRect>): DOMRect {
  const left = rect.left ?? 0;
  const top = rect.top ?? 0;
  const width = rect.width ?? 0;
  const height = rect.height ?? 0;
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

function stubElementRect(element: Element, rect: Partial<DOMRect>): void {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(makeRect(rect));
}

function stubSliderRect(
  slider: Element,
  position: Exclude<ProgressBarPosition, 'hidden'>,
  length = 400,
): void {
  const vertical = position === 'left' || position === 'right';
  stubElementRect(
    slider,
    vertical
      ? { left: 0, top: 0, width: 24, height: length }
      : { left: 0, top: 0, width: length, height: 24 },
  );
}

function pointFor(
  position: Exclude<ProgressBarPosition, 'hidden'>,
  offset: number,
): { clientX: number; clientY: number } {
  const vertical = position === 'left' || position === 'right';
  return vertical ? { clientX: 12, clientY: offset } : { clientX: offset, clientY: 12 };
}

function installPointerCapture(element: HTMLElement) {
  const captured = new Set<number>();
  const setPointerCapture = vi.fn((id: number) => {
    captured.add(id);
  });
  const releasePointerCapture = vi.fn((id: number) => {
    captured.delete(id);
  });
  const hasPointerCapture = vi.fn((id: number) => captured.has(id));

  Object.defineProperty(element, 'setPointerCapture', {
    configurable: true,
    value: setPointerCapture,
  });
  Object.defineProperty(element, 'releasePointerCapture', {
    configurable: true,
    value: releasePointerCapture,
  });
  Object.defineProperty(element, 'hasPointerCapture', {
    configurable: true,
    value: hasPointerCapture,
  });

  return { captured, setPointerCapture, releasePointerCapture, hasPointerCapture };
}

type PagesBarProps = Extract<ReaderProgressBarProps, { pageIndex: number }>;

function renderBar(overrides: Partial<PagesBarProps> = {}) {
  const onJump = vi.fn();
  const onShowControls = vi.fn();
  const props: PagesBarProps = {
    position: 'bottom',
    direction: 'ltr',
    pageIndex: 4,
    total: 24,
    controlsVisible: true,
    onJump,
    onShowControls,
    ...overrides,
  };
  const result = render(<ReaderProgressBar {...props} />);
  return { ...result, props, onJump, onShowControls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ReaderProgressBar rendering and ARIA', () => {
  it('draws nothing when position is hidden', () => {
    const { container } = renderBar({ position: 'hidden' });
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it.each(VISIBLE_POSITIONS)('exposes slider semantics and hides segments on %s', (position) => {
    const { container } = renderBar({ position, pageIndex: 13, total: 24 });
    const slider = screen.getByRole('slider', { name: READER_CONTROLS_LABELS.pageBar });
    const vertical = position === 'left' || position === 'right';

    expect(slider).toHaveAttribute('tabindex', '0');
    expect(slider).toHaveAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    expect(slider).toHaveAttribute('aria-valuemin', '1');
    expect(slider).toHaveAttribute('aria-valuemax', '24');
    expect(slider).toHaveAttribute('aria-valuenow', '14');
    expect(slider).toHaveAttribute('aria-valuetext', 'Página 14 de 24');

    const segments = container.querySelectorAll('[data-segment="true"]');
    expect(segments).toHaveLength(24);
    expect(segments[0]?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText('14 de 24')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each([
    [1, 'segmented', 1],
    [2, 'segmented', 2],
    [40, 'segmented', 40],
    [41, 'continuous', 0],
    [300, 'continuous', 0],
  ] as const)('renders %i pages in %s mode', (total, mode, segmentCount) => {
    const { container } = renderBar({ pageIndex: 0, total });
    const slider = screen.getByRole('slider');

    expect(slider).toHaveAttribute('data-track-mode', mode);
    expect(slider).toHaveAttribute('aria-valuemax', String(total));
    expect(container.querySelectorAll('[data-segment="true"]')).toHaveLength(segmentCount);
    if (mode === 'continuous') {
      expect(container.querySelector('[data-mark="true"]')).not.toBeNull();
    }
  });

  it('does not render the label when controls are hidden, not even during a mouse drag', () => {
    const { onJump } = renderBar({ controlsVisible: false, pageIndex: 2, total: 20 });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);

    expect(screen.queryByText('3 de 20')).toBeNull();

    fireEvent.pointerDown(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 300,
      clientY: 12,
    });
    expect(slider).toHaveAttribute('aria-valuenow', '16');
    expect(screen.queryByText('16 de 20')).toBeNull();

    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(onJump).toHaveBeenCalledWith(15);
    expect(screen.queryByText('16 de 20')).toBeNull();
  });
});

describe('ReaderProgressBar pointer interactions across positions and devices', () => {
  it.each(VISIBLE_POSITIONS)(
    'commits on pointerup, and drops without jumping on pointercancel or lostpointercapture (%s)',
    (position) => {
      for (const pointerType of ['mouse', 'touch', 'pen'] as const) {
        const { onJump, onShowControls, unmount } = renderBar({
          position,
          direction: 'ltr',
          pageIndex: 0,
          total: 20,
          controlsVisible: true,
        });
        const slider = screen.getByRole('slider');
        stubSliderRect(slider, position, 400);
        const capture = installPointerCapture(slider);

        // Release commits onJump once.
        fireEvent.pointerDown(slider, {
          pointerId: 1,
          pointerType,
          isPrimary: true,
          button: 0,
          ...pointFor(position, 210),
        });
        expect(capture.setPointerCapture).toHaveBeenCalledWith(1);
        expect(onJump).not.toHaveBeenCalled();
        expect(slider).toHaveAttribute('aria-valuenow', '11');

        fireEvent.pointerMove(slider, {
          pointerId: 1,
          pointerType,
          ...pointFor(position, 310),
        });
        expect(onJump).not.toHaveBeenCalled();
        expect(slider).toHaveAttribute('aria-valuenow', '16');
        expect(screen.getByText('16 de 20')).toBeInTheDocument();

        fireEvent.pointerUp(slider, { pointerId: 1, pointerType });
        expect(onJump).toHaveBeenCalledTimes(1);
        expect(onJump).toHaveBeenCalledWith(15);
        expect(onShowControls).not.toHaveBeenCalled();

        // Cancel drops the draft and calls nothing.
        onJump.mockClear();
        fireEvent.pointerDown(slider, {
          pointerId: 2,
          pointerType,
          isPrimary: true,
          button: 0,
          ...pointFor(position, 250),
        });
        expect(slider).toHaveAttribute('aria-valuenow', '13');

        fireEvent.pointerCancel(slider, { pointerId: 2, pointerType });
        expect(onJump).not.toHaveBeenCalled();
        expect(slider).toHaveAttribute('aria-valuenow', '1');

        // Lost capture without pointerup drops the draft and calls nothing.
        fireEvent.pointerDown(slider, {
          pointerId: 3,
          pointerType,
          isPrimary: true,
          button: 0,
          ...pointFor(position, 350),
        });
        expect(slider).toHaveAttribute('aria-valuenow', '18');

        fireEvent.lostPointerCapture(slider, { pointerId: 3, pointerType });
        fireEvent.pointerUp(slider, { pointerId: 3, pointerType });
        expect(onJump).not.toHaveBeenCalled();
        expect(slider).toHaveAttribute('aria-valuenow', '1');

        unmount();
      }
    },
  );

  it.each(VISIBLE_POSITIONS)(
    'handles hidden controls: touch/pen reveal on release only, cancel does nothing, mouse jumps (%s)',
    (position) => {
      for (const pointerType of ['touch', 'pen'] as const) {
        const { onJump, onShowControls, rerender, props, unmount } = renderBar({
          position,
          pageIndex: 5,
          total: 20,
          controlsVisible: false,
        });
        const slider = screen.getByRole('slider');
        stubSliderRect(slider, position, 400);

        // Down -> move -> controls appear mid-touch -> up: still only reveals, never jumps.
        fireEvent.pointerDown(slider, {
          pointerId: 10,
          pointerType,
          isPrimary: true,
          button: 0,
          ...pointFor(position, 350),
        });
        expect(slider).toHaveAttribute('aria-valuenow', '6');
        expect(onShowControls).not.toHaveBeenCalled();

        fireEvent.pointerMove(slider, {
          pointerId: 10,
          pointerType,
          ...pointFor(position, 380),
        });
        expect(slider).toHaveAttribute('aria-valuenow', '6');

        rerender(<ReaderProgressBar {...props} controlsVisible={true} />);

        fireEvent.pointerUp(slider, { pointerId: 10, pointerType });
        expect(onShowControls).toHaveBeenCalledTimes(1);
        expect(onJump).not.toHaveBeenCalled();

        // Cancel on hidden-controls touch does not even call onShowControls.
        onShowControls.mockClear();
        rerender(<ReaderProgressBar {...props} controlsVisible={false} />);
        fireEvent.pointerDown(slider, {
          pointerId: 11,
          pointerType,
          isPrimary: true,
          button: 0,
          ...pointFor(position, 350),
        });
        fireEvent.pointerCancel(slider, { pointerId: 11, pointerType });
        expect(onShowControls).not.toHaveBeenCalled();
        expect(onJump).not.toHaveBeenCalled();

        // Lost capture on hidden-controls touch does not call onShowControls either.
        fireEvent.pointerDown(slider, {
          pointerId: 12,
          pointerType,
          isPrimary: true,
          button: 0,
          ...pointFor(position, 350),
        });
        fireEvent.lostPointerCapture(slider, { pointerId: 12, pointerType });
        fireEvent.pointerUp(slider, { pointerId: 12, pointerType });
        expect(onShowControls).not.toHaveBeenCalled();
        expect(onJump).not.toHaveBeenCalled();

        unmount();
      }

      // Mouse with hidden controls still jumps.
      const { onJump, onShowControls } = renderBar({
        position,
        pageIndex: 5,
        total: 20,
        controlsVisible: false,
      });
      const slider = screen.getByRole('slider');
      stubSliderRect(slider, position, 400);

      fireEvent.pointerDown(slider, {
        pointerId: 20,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        ...pointFor(position, 350),
      });
      fireEvent.pointerUp(slider, { pointerId: 20, pointerType: 'mouse' });
      expect(onJump).toHaveBeenCalledWith(17);
      expect(onShowControls).not.toHaveBeenCalled();
    },
  );

  it('reverses horizontal bars in rtl and keeps side bars top-to-bottom', () => {
    for (const position of ['bottom', 'top'] as const) {
      const { onJump, unmount } = renderBar({
        position,
        direction: 'rtl',
        pageIndex: 0,
        total: 10,
      });
      const slider = screen.getByRole('slider');
      stubSliderRect(slider, position, 400);

      // Left edge in rtl is the last page (index 9).
      fireEvent.pointerDown(slider, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        clientX: 10,
        clientY: 12,
      });
      fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
      expect(onJump).toHaveBeenCalledWith(9);
      unmount();
    }

    for (const position of ['left', 'right'] as const) {
      const { onJump, unmount } = renderBar({
        position,
        direction: 'rtl',
        pageIndex: 5,
        total: 10,
      });
      const slider = screen.getByRole('slider');
      stubSliderRect(slider, position, 400);

      // Top edge on side bars is always page 1 (index 0), even in rtl.
      fireEvent.pointerDown(slider, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        clientX: 12,
        clientY: 10,
      });
      fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
      expect(onJump).toHaveBeenCalledWith(0);
      unmount();
    }
  });

  it('ignores a second pointer, non-primary pointer and non-left mouse button', () => {
    const { onJump } = renderBar({ pageIndex: 2, total: 20 });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);

    // Right click ignored.
    fireEvent.pointerDown(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 2,
      clientX: 300,
      clientY: 12,
    });
    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(onJump).not.toHaveBeenCalled();

    // Non-primary pointer ignored.
    fireEvent.pointerDown(slider, {
      pointerId: 2,
      pointerType: 'touch',
      isPrimary: false,
      button: 0,
      clientX: 300,
      clientY: 12,
    });
    fireEvent.pointerUp(slider, { pointerId: 2, pointerType: 'touch' });
    expect(onJump).not.toHaveBeenCalled();

    // Active drag with pointer 3 ignores pointer 4.
    fireEvent.pointerDown(slider, {
      pointerId: 3,
      pointerType: 'touch',
      isPrimary: true,
      button: 0,
      clientX: 250,
      clientY: 12,
    });
    fireEvent.pointerDown(slider, {
      pointerId: 4,
      pointerType: 'touch',
      isPrimary: false,
      button: 0,
      clientX: 10,
      clientY: 12,
    });
    fireEvent.pointerMove(slider, { pointerId: 4, pointerType: 'touch', clientX: 10, clientY: 12 });
    fireEvent.pointerUp(slider, { pointerId: 4, pointerType: 'touch' });
    expect(onJump).not.toHaveBeenCalled();
    expect(slider).toHaveAttribute('aria-valuenow', '13');

    fireEvent.pointerUp(slider, { pointerId: 3, pointerType: 'touch' });
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith(12);
  });

  it('does not call onJump when dragging away and returning to the same page', () => {
    const { onJump } = renderBar({ pageIndex: 5, total: 20 });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);

    fireEvent.pointerDown(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 350,
      clientY: 12,
    });
    expect(slider).toHaveAttribute('aria-valuenow', '18');

    // Back to page index 5 (segment 5 covers 100..120px on a 400px bar of 20 pages).
    fireEvent.pointerMove(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 110,
      clientY: 12,
    });
    expect(slider).toHaveAttribute('aria-valuenow', '6');

    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(onJump).not.toHaveBeenCalled();
  });

  it('keeps showing the draft if the parent changes pageIndex during a drag and compares on release', () => {
    const { onJump, rerender, props } = renderBar({ pageIndex: 2, total: 20 });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);

    fireEvent.pointerDown(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 210,
      clientY: 12,
    });
    expect(slider).toHaveAttribute('aria-valuenow', '11');

    // Parent changes pageIndex to 15 while pointer is still down: draft stays at 10 (display 11).
    rerender(<ReaderProgressBar {...props} pageIndex={15} />);
    expect(slider).toHaveAttribute('aria-valuenow', '11');

    // Releasing on 10 differs from parent's current 15 -> jumps to 10.
    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith(10);

    // If parent moves to the exact draft page before release, releasing does not jump.
    onJump.mockClear();
    fireEvent.pointerDown(slider, {
      pointerId: 2,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 310,
      clientY: 12,
    });
    rerender(<ReaderProgressBar {...props} pageIndex={15} />);
    fireEvent.pointerUp(slider, { pointerId: 2, pointerType: 'mouse' });
    expect(onJump).not.toHaveBeenCalled();
  });

  it('never calls onJump when the bar cannot measure itself (length 0)', () => {
    const { onJump } = renderBar({ pageIndex: 10, total: 20 });
    const slider = screen.getByRole('slider');
    // Default jsdom getBoundingClientRect returns width 0, height 0.

    fireEvent.pointerDown(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 100,
      clientY: 12,
    });
    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(onJump).not.toHaveBeenCalled();
  });

  it('drops an in-flight drag without calling onJump when position changes, hides or unmounts', () => {
    // 1. Position changes mid-drag.
    const first = renderBar({ position: 'bottom', pageIndex: 2, total: 20 });
    const firstSlider = screen.getByRole('slider');
    stubSliderRect(firstSlider, 'bottom', 400);
    fireEvent.pointerDown(firstSlider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 300,
      clientY: 12,
    });
    first.rerender(<ReaderProgressBar {...first.props} position="left" />);
    stubSliderRect(screen.getByRole('slider'), 'left', 400);
    fireEvent.pointerUp(screen.getByRole('slider'), { pointerId: 1, pointerType: 'mouse' });
    expect(first.onJump).not.toHaveBeenCalled();
    first.unmount();

    // 2. Bar becomes hidden mid-drag.
    const second = renderBar({ position: 'bottom', pageIndex: 2, total: 20 });
    const secondSlider = screen.getByRole('slider');
    stubSliderRect(secondSlider, 'bottom', 400);
    fireEvent.pointerDown(secondSlider, {
      pointerId: 2,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 300,
      clientY: 12,
    });
    second.rerender(<ReaderProgressBar {...second.props} position="hidden" />);
    expect(second.onJump).not.toHaveBeenCalled();
    second.unmount();

    // 3. Component unmounts mid-drag.
    const third = renderBar({ position: 'bottom', pageIndex: 2, total: 20 });
    const thirdSlider = screen.getByRole('slider');
    stubSliderRect(thirdSlider, 'bottom', 400);
    fireEvent.pointerDown(thirdSlider, {
      pointerId: 3,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 300,
      clientY: 12,
    });
    third.unmount();
    expect(third.onJump).not.toHaveBeenCalled();
  });

  it('stops pointer, click and contextmenu events from reaching the page under it, and never jumps on click', () => {
    const onParentPointerDown = vi.fn();
    const onParentPointerUp = vi.fn();
    const onParentClick = vi.fn();
    const onParentContextMenu = vi.fn();
    const onJump = vi.fn();

    render(
      <div
        onPointerDown={onParentPointerDown}
        onPointerUp={onParentPointerUp}
        onClick={onParentClick}
        onContextMenu={onParentContextMenu}
      >
        <ReaderProgressBar
          position="bottom"
          direction="ltr"
          pageIndex={3}
          total={20}
          controlsVisible
          onJump={onJump}
          onShowControls={vi.fn()}
        />
      </div>,
    );

    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);

    fireEvent.click(slider, { clientX: 350, clientY: 12 });
    expect(onJump).not.toHaveBeenCalled();
    expect(onParentClick).not.toHaveBeenCalled();

    fireEvent.pointerDown(slider, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 250,
      clientY: 12,
    });
    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(onParentPointerDown).not.toHaveBeenCalled();
    expect(onParentPointerUp).not.toHaveBeenCalled();

    const contextMenuEvent = createEvent.contextMenu(slider);
    fireEvent(slider, contextMenuEvent);
    expect(contextMenuEvent.defaultPrevented).toBe(true);
    expect(onParentContextMenu).not.toHaveBeenCalled();
  });

  it('supports continuous mode dragging on 41 and 300 pages in both directions', () => {
    for (const total of [41, 300]) {
      for (const direction of ['ltr', 'rtl'] as const) {
        const { onJump, unmount } = renderBar({
          position: 'bottom',
          direction,
          pageIndex: 10,
          total,
        });
        const slider = screen.getByRole('slider');
        stubSliderRect(slider, 'bottom', 400);

        fireEvent.pointerDown(slider, {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX: 400,
          clientY: 12,
        });
        fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse' });
        expect(onJump).toHaveBeenCalledWith(direction === 'ltr' ? total - 1 : 0);
        unmount();
      }
    }
  });
});

describe('ReaderProgressBar label clamping', () => {
  it('clamps horizontal labels inside 8px margins at first, middle and last page in ltr and rtl', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'slider') {
        return makeRect({ left: 0, top: 0, width: 400, height: 24 });
      }
      return makeRect({ left: 0, top: 0, width: 64, height: 24 });
    });

    // LTR: page 1 clamps to 8px, middle centers, last clamps to 400 - 8 - 64 = 328px.
    const { rerender, props } = renderBar({
      position: 'bottom',
      direction: 'ltr',
      pageIndex: 0,
      total: 24,
    });
    expect(screen.getByText('1 de 24')).toHaveStyle({ left: '8px' });

    rerender(<ReaderProgressBar {...props} pageIndex={11} />);
    // markCenter(11, 400, 24, false) = (11.5 / 24) * 400 = 191.6667; minus 32 = 159.6667.
    const middleLeft = Number.parseFloat(screen.getByText('12 de 24').style.left);
    expect(middleLeft).toBeGreaterThan(150);
    expect(middleLeft).toBeLessThan(170);

    rerender(<ReaderProgressBar {...props} pageIndex={23} />);
    expect(screen.getByText('24 de 24')).toHaveStyle({ left: '328px' });

    // RTL: page 1 clamps to right (328px), last clamps to left (8px).
    rerender(<ReaderProgressBar {...props} direction="rtl" pageIndex={0} />);
    expect(screen.getByText('1 de 24')).toHaveStyle({ left: '328px' });

    rerender(<ReaderProgressBar {...props} direction="rtl" pageIndex={23} />);
    expect(screen.getByText('24 de 24')).toHaveStyle({ left: '8px' });
  });

  it('clamps vertical side-bar labels respecting labelInsets and 8px margins', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'slider') {
        return makeRect({ left: 0, top: 0, width: 24, height: 800 });
      }
      return makeRect({ left: 0, top: 0, width: 64, height: 24 });
    });

    const { rerender, props } = renderBar({
      position: 'left',
      direction: 'rtl',
      pageIndex: 0,
      total: 24,
      labelInsets: { start: 64, end: 76 },
    });

    // min = 8 + 64 = 72px.
    expect(screen.getByText('1 de 24')).toHaveStyle({ top: '72px' });

    // Middle page stays centered near 400px.
    rerender(<ReaderProgressBar {...props} pageIndex={11} />);
    const middleTop = Number.parseFloat(screen.getByText('12 de 24').style.top);
    expect(middleTop).toBeGreaterThan(360);
    expect(middleTop).toBeLessThan(390);

    // max = 800 - 8 - 76 = 716px; start = 716 - 24 = 692px.
    rerender(<ReaderProgressBar {...props} pageIndex={23} />);
    expect(screen.getByText('24 de 24')).toHaveStyle({ top: '692px' });
  });
});

describe('ReaderProgressBar keyboard navigation', () => {
  it('follows visible direction on horizontal and vertical bars, and stops propagation of bar keys', () => {
    const onParentKeyDown = vi.fn();
    const onJump = vi.fn();

    const { rerender } = render(
      <div onKeyDown={onParentKeyDown}>
        <ReaderProgressBar
          position="bottom"
          direction="rtl"
          pageIndex={10}
          total={50}
          controlsVisible
          onJump={onJump}
          onShowControls={vi.fn()}
        />
      </div>,
    );

    const slider = screen.getByRole('slider');

    // RTL horizontal: ArrowLeft advances, ArrowRight goes back.
    const leftEvent = createEvent.keyDown(slider, { key: 'ArrowLeft' });
    fireEvent(slider, leftEvent);
    expect(leftEvent.defaultPrevented).toBe(true);
    expect(onJump).toHaveBeenLastCalledWith(11);
    expect(onParentKeyDown).not.toHaveBeenCalled();

    const rightEvent = createEvent.keyDown(slider, { key: 'ArrowRight' });
    fireEvent(slider, rightEvent);
    expect(rightEvent.defaultPrevented).toBe(true);
    expect(onJump).toHaveBeenLastCalledWith(9);

    fireEvent.keyDown(slider, { key: 'Home' });
    expect(onJump).toHaveBeenLastCalledWith(0);

    fireEvent.keyDown(slider, { key: 'End' });
    expect(onJump).toHaveBeenLastCalledWith(49);

    fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(onJump).toHaveBeenLastCalledWith(0);

    fireEvent.keyDown(slider, { key: 'PageDown' });
    expect(onJump).toHaveBeenLastCalledWith(20);

    // At the edge (page 0), ArrowRight in RTL is still a bar key: prevented & stopped, no onJump.
    onJump.mockClear();
    rerender(
      <div onKeyDown={onParentKeyDown}>
        <ReaderProgressBar
          position="bottom"
          direction="rtl"
          pageIndex={0}
          total={50}
          controlsVisible
          onJump={onJump}
          onShowControls={vi.fn()}
        />
      </div>,
    );
    const edgeEvent = createEvent.keyDown(slider, { key: 'ArrowRight' });
    fireEvent(slider, edgeEvent);
    expect(edgeEvent.defaultPrevented).toBe(true);
    expect(onParentKeyDown).not.toHaveBeenCalled();
    expect(onJump).not.toHaveBeenCalled();

    // Vertical bar: ArrowUp goes back, ArrowDown goes forward even in rtl.
    rerender(
      <div onKeyDown={onParentKeyDown}>
        <ReaderProgressBar
          position="right"
          direction="rtl"
          pageIndex={10}
          total={50}
          controlsVisible
          onJump={onJump}
          onShowControls={vi.fn()}
        />
      </div>,
    );
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    expect(onJump).toHaveBeenLastCalledWith(9);
    fireEvent.keyDown(slider, { key: 'ArrowDown' });
    expect(onJump).toHaveBeenLastCalledWith(11);
    expect(onParentKeyDown).not.toHaveBeenCalled();
  });

  it('bubbles non-bar keys and ignores keys with Ctrl, Alt or Meta', () => {
    const onParentKeyDown = vi.fn();
    const onJump = vi.fn();

    const { rerender } = render(
      <div onKeyDown={onParentKeyDown}>
        <ReaderProgressBar
          position="bottom"
          direction="ltr"
          pageIndex={10}
          total={50}
          controlsVisible
          onJump={onJump}
          onShowControls={vi.fn()}
        />
      </div>,
    );

    const slider = screen.getByRole('slider');

    // Keys not belonging to a horizontal bar bubble untouched.
    for (const key of ['ArrowUp', 'ArrowDown', 'x', ' ', 'Escape', 'f', '?']) {
      const event = createEvent.keyDown(slider, { key });
      fireEvent(slider, event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(onParentKeyDown).toHaveBeenCalledTimes(7);
    expect(onJump).not.toHaveBeenCalled();

    // Modifier keys do nothing and bubble.
    onParentKeyDown.mockClear();
    for (const mod of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      const event = createEvent.keyDown(slider, { key: 'ArrowRight', ...mod });
      fireEvent(slider, event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(onParentKeyDown).toHaveBeenCalledTimes(3);
    expect(onJump).not.toHaveBeenCalled();

    // On vertical bars, ArrowLeft and ArrowRight bubble to the reader.
    onParentKeyDown.mockClear();
    rerender(
      <div onKeyDown={onParentKeyDown}>
        <ReaderProgressBar
          position="left"
          direction="ltr"
          pageIndex={10}
          total={50}
          controlsVisible
          onJump={onJump}
          onShowControls={vi.fn()}
        />
      </div>,
    );
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      const event = createEvent.keyDown(slider, { key });
      fireEvent(slider, event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(onParentKeyDown).toHaveBeenCalledTimes(2);
    expect(onJump).not.toHaveBeenCalled();
  });

  it('handles 1-page works safely without jumping on any key', () => {
    const onJump = vi.fn();
    renderBar({ pageIndex: 0, total: 1, onJump });
    const slider = screen.getByRole('slider');

    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']) {
      fireEvent.keyDown(slider, { key });
    }
    expect(onJump).not.toHaveBeenCalled();
  });

  it('covers all five positions cleanly', () => {
    expect(ALL_POSITIONS).toHaveLength(5);
    for (const position of ALL_POSITIONS) {
      const { unmount } = renderBar({ position });
      if (position === 'hidden') {
        expect(screen.queryByRole('slider')).toBeNull();
      } else {
        expect(screen.getByRole('slider')).toBeInTheDocument();
      }
      unmount();
    }
  });
});

type ContinuousBarProps = Extract<ReaderProgressBarProps, { kind: 'continuous' }>;

function renderContinuousBar(overrides: Partial<ContinuousBarProps> = {}) {
  const onJump = vi.fn();
  const onShowControls = vi.fn();
  const props: ContinuousBarProps = {
    kind: 'continuous',
    position: 'bottom',
    direction: 'ltr',
    fraction: 0.42,
    controlsVisible: true,
    onJump,
    onShowControls,
    ...overrides,
  };
  const result = render(<ReaderProgressBar {...props} />);
  return { ...result, props, onJump, onShowControls };
}

const PRIMARY = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 } as const;

describe('ReaderProgressBar continuous kind', () => {
  it.each(VISIBLE_POSITIONS)('is a slider in percent with a continuous track (%s)', (position) => {
    const { container } = renderContinuousBar({ position, fraction: 0.424 });
    const slider = screen.getByRole('slider', { name: READER_CONTROLS_LABELS.bookBar });

    expect(slider).toHaveAttribute('aria-valuemin', '0');
    expect(slider).toHaveAttribute('aria-valuemax', '100');
    expect(slider).toHaveAttribute('aria-valuenow', '42');
    expect(slider).toHaveAttribute('aria-valuetext', READER_CONTROLS_LABELS.bookAnnouncement(42));
    expect(slider).toHaveAttribute('data-track-mode', 'continuous');
    expect(container.querySelectorAll('[data-segment="true"]')).toHaveLength(0);
    expect(screen.getByText(READER_CONTROLS_LABELS.bookPercent(42))).toBeInTheDocument();
  });

  it.each(VISIBLE_POSITIONS)('jumps to the exact point once, on release only (%s)', (position) => {
    const { onJump } = renderContinuousBar({ position });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, position, 400);
    installPointerCapture(slider);

    fireEvent.pointerDown(slider, { ...PRIMARY, ...pointFor(position, 101) });
    fireEvent.pointerMove(slider, { ...PRIMARY, ...pointFor(position, 133) });
    expect(onJump).not.toHaveBeenCalled();
    expect(slider).toHaveAttribute('aria-valuenow', '33');

    fireEvent.pointerUp(slider, { ...PRIMARY });
    expect(onJump).toHaveBeenCalledExactlyOnceWith(133 / 400, 'pointer');
  });

  it.each([
    ['ltr', 'bottom', 0, 0],
    ['ltr', 'bottom', 400, 1],
    ['ltr', 'bottom', -30, 0],
    ['ltr', 'bottom', 460, 1],
    ['rtl', 'bottom', 0, 1],
    ['rtl', 'bottom', 399, 0],
    ['rtl', 'left', 0, 0],
    ['ltr', 'right', 399, 1],
  ] as const)(
    'reaches the two ends exactly (%s, %s, at %i px)',
    (direction, position, offset, fraction) => {
      const { onJump } = renderContinuousBar({ direction, position });
      const slider = screen.getByRole('slider');
      stubSliderRect(slider, position, 400);
      installPointerCapture(slider);

      fireEvent.pointerDown(slider, { ...PRIMARY, ...pointFor(position, offset) });
      fireEvent.pointerUp(slider, { ...PRIMARY });

      expect(onJump).toHaveBeenCalledExactlyOnceWith(fraction, 'pointer');
    },
  );

  it.each([
    ['ltr', 'bottom', 'ArrowRight', 0.43],
    ['ltr', 'bottom', 'ArrowLeft', 0.41],
    ['rtl', 'bottom', 'ArrowLeft', 0.43],
    ['rtl', 'top', 'ArrowRight', 0.41],
    ['rtl', 'left', 'ArrowDown', 0.43],
    ['ltr', 'right', 'ArrowUp', 0.41],
    ['ltr', 'bottom', 'PageDown', 0.52],
    ['rtl', 'bottom', 'PageUp', 0.32],
    ['ltr', 'bottom', 'Home', 0],
    ['rtl', 'bottom', 'End', 1],
  ] as const)(
    'steps in whole percents with the keys (%s, %s, %s)',
    (direction, position, key, expected) => {
      // 0.424 reads as 42%: the steps start there.
      const { onJump } = renderContinuousBar({ direction, position, fraction: 0.424 });

      fireEvent.keyDown(screen.getByRole('slider'), { key });

      expect(onJump).toHaveBeenCalledExactlyOnceWith(expected, 'key');
    },
  );

  it.each([
    [0, 'Home', null],
    [0, 'ArrowLeft', null],
    [1, 'End', null],
    [1, 'ArrowRight', null],
    // Shown as 0% but not at the start yet.
    [0.004, 'Home', 0],
    [0.996, 'End', 1],
  ] as const)('at %d, %s jumps only when not at that end already', (fraction, key, expected) => {
    const { onJump } = renderContinuousBar({ fraction });

    fireEvent.keyDown(screen.getByRole('slider'), { key });

    if (expected === null) expect(onJump).not.toHaveBeenCalled();
    else expect(onJump).toHaveBeenCalledExactlyOnceWith(expected, 'key');
  });

  it.each(['pointerCancel', 'lostPointerCapture'] as const)('drops a drag on %s', (end) => {
    const { onJump } = renderContinuousBar();
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);
    installPointerCapture(slider);

    fireEvent.pointerDown(slider, { ...PRIMARY, ...pointFor('bottom', 300) });
    fireEvent[end](slider, { ...PRIMARY });
    fireEvent.pointerUp(slider, { ...PRIMARY });

    expect(onJump).not.toHaveBeenCalled();
    expect(slider).toHaveAttribute('aria-valuenow', '42');
  });

  it('a key during a drag does not jump before the release, when asked so', () => {
    const { onJump } = renderContinuousBar({ keysOffInDrag: true });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);
    installPointerCapture(slider);

    fireEvent.pointerDown(slider, { ...PRIMARY, ...pointFor('bottom', 300) });
    fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.pointerCancel(slider, { ...PRIMARY });
    expect(onJump).not.toHaveBeenCalled();

    fireEvent.keyDown(slider, { key: 'End' });
    expect(onJump).toHaveBeenCalledTimes(1);
  });

  it('only shows the controls when a finger touches the hidden ones', () => {
    const { onJump, onShowControls } = renderContinuousBar({ controlsVisible: false });
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 400);
    const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 };

    fireEvent.pointerDown(slider, { ...touch, ...pointFor('bottom', 300) });
    fireEvent.pointerUp(slider, touch);

    expect(onShowControls).toHaveBeenCalledTimes(1);
    expect(onJump).not.toHaveBeenCalled();
  });

  it('does not jump from a bar that cannot be measured', () => {
    const { onJump } = renderContinuousBar();
    const slider = screen.getByRole('slider');
    stubSliderRect(slider, 'bottom', 0);

    fireEvent.pointerDown(slider, { ...PRIMARY, ...pointFor('bottom', 100) });
    fireEvent.pointerUp(slider, { ...PRIMARY });

    expect(onJump).not.toHaveBeenCalled();
  });

  it.each([
    [Number.NaN, '0'],
    [Number.POSITIVE_INFINITY, '100'],
    [Number.NEGATIVE_INFINITY, '0'],
    [-0.5, '0'],
    [7, '100'],
  ] as const)('clamps a fraction of %d to %s%%', (fraction, now) => {
    renderContinuousBar({ fraction });

    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', now);
  });
});
