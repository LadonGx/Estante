import { StrictMode, createElement } from 'react';
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProgressBarPosition } from '@estante/shared';
import {
  PROGRESS_BAR_BOTTOM_GAP,
  PROGRESS_BAR_BOTTOM_INSET,
  PROGRESS_BAR_HIT_SIZE,
  PROGRESS_BAR_LABEL_HEIGHT,
  READER_BOTTOM_INSET_VAR,
  READER_CONTROLS_ATTR,
  READER_DRAWER_WIDTH_VAR,
  READER_RAIL_ATTR,
  readerBottomInsetValue,
  useReaderChrome,
  type ReaderChrome,
} from './use-reader-chrome';

afterEach(() => {
  const root = document.documentElement;
  root.style.removeProperty(READER_BOTTOM_INSET_VAR);
  root.style.removeProperty(READER_DRAWER_WIDTH_VAR);
  root.removeAttribute(READER_CONTROLS_ATTR);
  root.removeAttribute(READER_RAIL_ATTR);
});

describe('useReaderChrome', () => {
  it('computes the bottom inset from hit area, label height and gap', () => {
    expect(PROGRESS_BAR_BOTTOM_INSET).toBe(
      PROGRESS_BAR_HIT_SIZE + PROGRESS_BAR_LABEL_HEIGHT + PROGRESS_BAR_BOTTOM_GAP,
    );
    expect(PROGRESS_BAR_HIT_SIZE).toBeGreaterThanOrEqual(24);
    expect(readerBottomInsetValue('bottom')).toBe(
      `calc(${PROGRESS_BAR_BOTTOM_INSET}px + env(safe-area-inset-bottom, 0px))`,
    );
  });

  it('publishes all root variables and attributes and cleans them up on unmount', () => {
    const root = document.documentElement;
    const { unmount } = renderHook((props: ReaderChrome) => useReaderChrome(props), {
      initialProps: {
        layout: 'desktop',
        bar: 'bottom',
        railSide: 'right',
        drawerWidth: 360,
      },
    });

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe(
      `calc(${PROGRESS_BAR_BOTTOM_INSET}px + env(safe-area-inset-bottom, 0px))`,
    );
    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('360px');
    expect(root.getAttribute(READER_CONTROLS_ATTR)).toBe('desktop');
    expect(root.getAttribute(READER_RAIL_ATTR)).toBe('right');

    unmount();

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe('');
    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('');
    expect(root.hasAttribute(READER_CONTROLS_ATTR)).toBe(false);
    expect(root.hasAttribute(READER_RAIL_ATTR)).toBe(false);
  });

  it.each<ProgressBarPosition | null>(['left', 'top', 'right', 'hidden', null])(
    'sets --reader-bottom-inset to 0px when bar is %s',
    (bar) => {
      const { unmount } = renderHook(() =>
        useReaderChrome({
          layout: 'phone',
          bar,
          railSide: bar === 'right' ? 'left' : 'right',
          drawerWidth: 0,
        }),
      );

      expect(document.documentElement.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe('0px');
      unmount();
    },
  );

  it('updates root variables and attributes whenever chrome changes', () => {
    const root = document.documentElement;
    const { rerender, unmount } = renderHook((props: ReaderChrome) => useReaderChrome(props), {
      initialProps: {
        layout: 'desktop',
        bar: null,
        railSide: 'right',
        drawerWidth: 0,
      },
    });

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe('0px');
    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('0px');
    expect(root.getAttribute(READER_CONTROLS_ATTR)).toBe('desktop');
    expect(root.getAttribute(READER_RAIL_ATTR)).toBe('right');

    rerender({
      layout: 'desktop',
      bar: 'bottom',
      railSide: 'right',
      drawerWidth: 380,
    });

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe(
      `calc(${PROGRESS_BAR_BOTTOM_INSET}px + env(safe-area-inset-bottom, 0px))`,
    );
    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('380px');

    rerender({
      layout: 'phone-landscape',
      bar: 'right',
      railSide: 'left',
      drawerWidth: 0,
    });

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe('0px');
    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('0px');
    expect(root.getAttribute(READER_CONTROLS_ATTR)).toBe('phone-landscape');
    expect(root.getAttribute(READER_RAIL_ATTR)).toBe('left');

    rerender({
      layout: 'phone',
      bar: 'bottom',
      railSide: 'right',
      drawerWidth: -20,
    });

    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('0px');
    expect(root.getAttribute(READER_CONTROLS_ATTR)).toBe('phone');

    unmount();
    expect(root.hasAttribute(READER_CONTROLS_ATTR)).toBe(false);
  });

  it('survives StrictMode double mount and still cleans up on unmount', () => {
    const root = document.documentElement;
    const { unmount } = renderHook(
      () =>
        useReaderChrome({
          layout: 'tablet',
          bar: 'bottom',
          railSide: 'left',
          drawerWidth: 0,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(StrictMode, null, children),
      },
    );

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe(
      `calc(${PROGRESS_BAR_BOTTOM_INSET}px + env(safe-area-inset-bottom, 0px))`,
    );
    expect(root.getAttribute(READER_CONTROLS_ATTR)).toBe('tablet');
    expect(root.getAttribute(READER_RAIL_ATTR)).toBe('left');

    unmount();

    expect(root.style.getPropertyValue(READER_BOTTOM_INSET_VAR)).toBe('');
    expect(root.style.getPropertyValue(READER_DRAWER_WIDTH_VAR)).toBe('');
    expect(root.hasAttribute(READER_CONTROLS_ATTR)).toBe(false);
    expect(root.hasAttribute(READER_RAIL_ATTR)).toBe(false);
  });
});
