import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { DEFAULT_READER_SETTINGS, type ReaderSettings } from '@estante/shared';
import type { ReaderSession } from '../../../data/repos';
import { ReaderLoading } from '../reader-loading';
import styles from '../reader-loading.module.css';
import { supportedVisual } from './supported-visual';
import type { ReaderFit, ReaderMode } from './types';

type Visual = ReaderSettings['visual'];

const visual = (mode: Visual['mode'], fit: Visual['fit']): Visual => ({
  ...DEFAULT_READER_SETTINGS.visual,
  mode,
  fit,
});

describe('supportedVisual', () => {
  it.each([
    ['double', 'screen', 'single', 'screen'],
    ['double', 'original', 'single', 'screen'],
    ['single', 'original', 'single', 'screen'],
    ['longStrip', 'original', 'longStrip', 'screen'],
    ['double', 'width', 'single', 'width'],
  ] as const)('shows %s / %s as %s / %s, without mutating it', (mode, fit, asMode, asFit) => {
    const stored = Object.freeze(visual(mode, fit));
    expect(supportedVisual(stored)).toEqual({ ...stored, mode: asMode, fit: asFit });
  });

  it.each([
    ['single', 'screen'],
    ['single', 'width'],
    ['longStrip', 'screen'],
    ['longStrip', 'width'],
  ] as const)('returns the same object for %s / %s', (mode, fit) => {
    const stored = visual(mode, fit);
    expect(supportedVisual(stored)).toBe(stored);
  });

  it('narrows mode and fit to what the reader draws', () => {
    const shown = supportedVisual(visual('double', 'original'));
    expectTypeOf(shown.mode).toEqualTypeOf<ReaderMode>();
    expectTypeOf(shown.fit).toEqualTypeOf<ReaderFit>();
    expectTypeOf(shown.brightness).toEqualTypeOf<number>();
  });
});

describe('reader skeleton', () => {
  function shapeClass(mode: Visual['mode'], fit: Visual['fit']): string {
    // Only what the skeleton reads of a session.
    const session = {
      file: { format: 'cbz', label: 'Cap. 1' },
      files: [],
      work: { id: 'work-1', title: 'Obra de teste' },
      readerSettings: { visual: visual(mode, fit), text: DEFAULT_READER_SETTINGS.text },
    } as unknown as ReaderSession;
    const { unmount } = render(
      <MemoryRouter>
        <ReaderLoading session={session} show />
      </MemoryRouter>,
    );
    const className = screen.getByTestId('page-shape').className;
    unmount();
    return className;
  }

  it.each([
    ['double', 'screen', 'single', 'screen'],
    ['single', 'original', 'single', 'screen'],
    ['double', 'original', 'single', 'screen'],
    ['double', 'width', 'single', 'width'],
    ['longStrip', 'original', 'longStrip', 'screen'],
  ] as const)('draws %s / %s with the shape of %s / %s', (mode, fit, asMode, asFit) => {
    expect(shapeClass(mode, fit)).toBe(shapeClass(asMode, asFit));
  });

  it('keeps a different shape for each thing the reader draws', () => {
    expect(styles.pageScreen).toBeTruthy();
    expect(shapeClass('double', 'original')).toContain(styles.pageScreen);
    expect(shapeClass('longStrip', 'original')).toContain(styles.pageStripScreen);
  });
});
