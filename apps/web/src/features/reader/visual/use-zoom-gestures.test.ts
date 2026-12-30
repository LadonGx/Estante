import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useZoomGestures } from './use-zoom-gestures';

let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let area: HTMLDivElement;
let page: HTMLDivElement;

beforeEach(() => {
  frames = new Map();
  nextFrame = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    nextFrame += 1;
    frames.set(nextFrame, callback);
    return nextFrame;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  area = document.createElement('div');
  page = document.createElement('div');
  area.append(page);
  document.body.append(area);
});

afterEach(() => {
  area.remove();
  vi.restoreAllMocks();
});

function runFrame(): void {
  const callbacks = [...frames.values()];
  frames.clear();
  callbacks.forEach((callback) => callback(0));
}

function setup(zoom = 1) {
  const onZoom = vi.fn<(zoom: number, point: { x: number; y: number }) => void>();
  const areaRef = { current: area };
  const view = renderHook(
    (props: { zoom: number; onZoom: typeof onZoom }) => useZoomGestures({ areaRef, ...props }),
    { initialProps: { zoom, onZoom } },
  );
  return { ...view, onZoom };
}

function wheel(target: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

interface Finger {
  identifier: number;
  clientX: number;
  clientY: number;
}

const finger = (identifier: number, clientX: number, clientY = 100): Finger => ({
  identifier,
  clientX,
  clientY,
});

/** jsdom has no `Touch`: an event with the two lists the hook reads. */
function touch(type: string, touches: Finger[], changed: Finger[]): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: touches },
    changedTouches: { value: changed },
  });
  page.dispatchEvent(event);
  return event;
}

/** Two fingers 100 px apart, centred at x 150. */
function startPinch() {
  const a = finger(1, 100);
  const b = finger(2, 200);
  const first = touch('touchstart', [a], [a]);
  const second = touch('touchstart', [a, b], [b]);
  return { a, b, first, second };
}

describe('wheel', () => {
  it('zooms with Ctrl or Meta and keeps the browser out', () => {
    const { onZoom } = setup();
    const event = wheel(page, { ctrlKey: true, deltaY: -100, clientX: 40, clientY: 60 });
    expect(event.defaultPrevented).toBe(true);
    runFrame();
    expect(onZoom).toHaveBeenCalledWith(1.11, { x: 40, y: 60 });
    expect(wheel(page, { metaKey: true, deltaY: -100 }).defaultPrevented).toBe(true);
  });

  it('leaves a plain wheel alone', () => {
    const { onZoom } = setup();
    expect(wheel(page, { deltaY: -100 }).defaultPrevented).toBe(false);
    runFrame();
    expect(onZoom).not.toHaveBeenCalled();
  });

  it('does not touch a wheel outside the area', () => {
    setup();
    expect(wheel(document.body, { ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(false);
  });

  it('keeps the browser out at the limits, without a zoom to tell', () => {
    const { onZoom } = setup(3);
    expect(wheel(page, { ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(true);
    runFrame();
    expect(onZoom).not.toHaveBeenCalled();
  });

  it('calls once per frame with everything that happened in it', () => {
    const { onZoom } = setup();
    wheel(page, { ctrlKey: true, deltaY: -100, clientX: 1 });
    wheel(page, { ctrlKey: true, deltaY: -100, clientX: 2 });
    runFrame();
    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(onZoom).toHaveBeenCalledWith(1.23, { x: 2, y: 0 });
  });

  it('uses the latest zoom and callback without listening again', () => {
    const add = vi.spyOn(area, 'addEventListener');
    const { rerender } = setup();
    const added = add.mock.calls.length;
    const later = vi.fn();
    rerender({ zoom: 2, onZoom: later });
    wheel(page, { ctrlKey: true, deltaY: -100 });
    runFrame();
    expect(later).toHaveBeenCalledWith(2.21, { x: 0, y: 0 });
    expect(add).toHaveBeenCalledTimes(added);
  });
});

describe('pinch', () => {
  it('never touches one finger', () => {
    const { result, onZoom } = setup();
    const a = finger(1, 100);
    expect(touch('touchstart', [a], [a]).defaultPrevented).toBe(false);
    expect(touch('touchmove', [finger(1, 300)], [finger(1, 300)]).defaultPrevented).toBe(false);
    runFrame();
    expect(onZoom).not.toHaveBeenCalled();
    expect(result.current.isPinching()).toBe(false);
  });

  it('zooms from the distance between two fingers, around their middle', () => {
    const { result, onZoom } = setup();
    const { a, first, second } = startPinch();
    expect(first.defaultPrevented).toBe(false);
    expect(second.defaultPrevented).toBe(true);
    expect(result.current.isPinching()).toBe(true);

    const moved = finger(2, 300);
    expect(touch('touchmove', [a, moved], [moved]).defaultPrevented).toBe(true);
    runFrame();
    expect(onZoom).toHaveBeenCalledWith(2, { x: 200, y: 100 });
  });

  it('ignores a third finger', () => {
    const { onZoom } = setup();
    const { a, b } = startPinch();
    const c = finger(3, 900);
    touch('touchstart', [a, b, c], [c]);
    touch('touchmove', [a, finger(2, 250), finger(3, 20)], [finger(2, 250)]);
    runFrame();
    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(onZoom).toHaveBeenCalledWith(1.5, { x: 175, y: 100 });
  });

  it('ends without a jump when a finger is lifted, and lasts until all left', () => {
    const { result, onZoom } = setup();
    const { a, b } = startPinch();
    touch('touchend', [a], [b]);
    expect(touch('touchmove', [finger(1, 500)], [finger(1, 500)]).defaultPrevented).toBe(true);
    runFrame();
    expect(onZoom).not.toHaveBeenCalled();
    expect(result.current.isPinching()).toBe(true);
    touch('touchend', [], [a]);
    expect(result.current.isPinching()).toBe(false);
  });

  it('starts over from the zoom on screen when the second finger comes back', () => {
    const { onZoom } = setup();
    const { a, b } = startPinch();
    touch('touchmove', [a, finger(2, 300)], [finger(2, 300)]);
    runFrame();
    touch('touchend', [a], [b]);
    const back = finger(4, 150);
    touch('touchstart', [a, back], [back]);
    touch('touchmove', [a, finger(4, 175)], [finger(4, 175)]);
    runFrame();
    expect(onZoom).toHaveBeenLastCalledWith(3, { x: 137.5, y: 100 });
  });

  it('forgets fingers whose end never arrived', () => {
    const { result } = setup();
    startPinch();
    const next = finger(9, 10);
    expect(touch('touchstart', [next], [next]).defaultPrevented).toBe(false);
    expect(result.current.isPinching()).toBe(false);
  });

  it('ends on touchcancel', () => {
    const { result } = setup();
    const { a, b } = startPinch();
    touch('touchcancel', [], [a, b]);
    expect(result.current.isPinching()).toBe(false);
  });
});

describe('unmount', () => {
  it('says nothing and listens to nothing after it', () => {
    const { onZoom, unmount } = setup();
    wheel(page, { ctrlKey: true, deltaY: -100 });
    unmount();
    runFrame();
    expect(onZoom).not.toHaveBeenCalled();
    expect(wheel(page, { ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(false);
  });
});
