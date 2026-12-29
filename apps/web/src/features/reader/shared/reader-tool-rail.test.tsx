import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { ReaderToolRail, type ReaderToolRailProps } from './reader-tool-rail';

function renderRail(overrides: Partial<ReaderToolRailProps> = {}) {
  const props: ReaderToolRailProps = {
    layout: 'desktop',
    railSide: 'right',
    barPosition: 'bottom',
    hasChapters: true,
    chaptersNoun: 'chapters',
    previousFileHref: '/ler/prev',
    nextFileHref: '/ler/next',
    mode: {
      current: 'single',
      label: READER_CONTROLS_LABELS.modeSingle,
      onCycle: vi.fn(),
    },
    activePanel: 'none',
    onTogglePanel: vi.fn(),
    isFullscreen: false,
    canFullscreen: true,
    onToggleFullscreen: vi.fn(),
    ...overrides,
  };

  return {
    ...render(
      <MemoryRouter>
        <ReaderToolRail {...props} />
      </MemoryRouter>,
    ),
    props,
  };
}

describe('ReaderToolRail', () => {
  it('renders desktop rail tools in order with shortcut tooltips, railSide and fullscreen state', () => {
    const { container, rerender, props } = renderRail({ railSide: 'left', barPosition: 'right' });

    expect(container.firstElementChild).toHaveAttribute('data-side', 'left');

    const toolbar = screen.getByRole('toolbar', { name: READER_CONTROLS_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');

    const controls = Array.from(toolbar.querySelectorAll('a, button'));
    expect(controls.map((el) => el.getAttribute('aria-label'))).toEqual([
      READER_CONTROLS_LABELS.chapters,
      READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeSingle),
      READER_CONTROLS_LABELS.fullscreen,
      READER_CONTROLS_LABELS.settings,
      READER_CONTROLS_LABELS.shortcuts,
    ]);

    expect(screen.getByText('Capítulos (C)')).toBeInTheDocument();
    expect(screen.getByText('Tela cheia (F)')).toBeInTheDocument();
    expect(screen.getByText('Configurações (S)')).toBeInTheDocument();
    expect(screen.getByText('Atalhos (?)')).toBeInTheDocument();

    fireEvent.click(controls[1]!);
    expect(props.mode!.onCycle).toHaveBeenCalledTimes(1);

    const fsButton = screen.getByRole('button', { name: READER_CONTROLS_LABELS.fullscreen });
    expect(fsButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(fsButton);
    expect(props.onToggleFullscreen).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <ReaderToolRail {...props} isFullscreen />
      </MemoryRouter>,
    );
    const exitFsButton = screen.getByRole('button', {
      name: READER_CONTROLS_LABELS.exitFullscreen,
    });
    expect(exitFsButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('omits fullscreen when unsupported and omits chapters on a one-file work', () => {
    renderRail({ canFullscreen: false, hasChapters: false });

    const toolbar = screen.getByRole('toolbar', { name: READER_CONTROLS_LABELS.tools });
    const labels = Array.from(toolbar.querySelectorAll('a, button')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeSingle),
      READER_CONTROLS_LABELS.settings,
      READER_CONTROLS_LABELS.shortcuts,
    ]);
  });

  it('renders phone-landscape rail with Capítulos, Configurações and Tela cheia only', () => {
    renderRail({ layout: 'phone-landscape', chaptersNoun: 'volumes' });

    const toolbar = screen.getByRole('toolbar', { name: READER_CONTROLS_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');
    const labels = Array.from(toolbar.querySelectorAll('a, button')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      READER_CONTROLS_LABELS.volumes,
      READER_CONTROLS_LABELS.settings,
      READER_CONTROLS_LABELS.fullscreen,
    ]);
  });

  it('renders standing phone horizontal row with prev, chapters, settings, fullscreen, next (and reduces for 1 file)', () => {
    const { rerender, props } = renderRail({ layout: 'phone', previousFileHref: null });

    const toolbar = screen.getByRole('toolbar', { name: READER_CONTROLS_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'horizontal');
    const controls = Array.from(toolbar.querySelectorAll('a, button'));
    expect(controls.map((el) => el.getAttribute('aria-label'))).toEqual([
      READER_CONTROLS_LABELS.previousChapter,
      READER_CONTROLS_LABELS.chapters,
      READER_CONTROLS_LABELS.settings,
      READER_CONTROLS_LABELS.fullscreen,
      READER_CONTROLS_LABELS.nextChapter,
    ]);
    expect(controls[0]).toBeDisabled();
    expect(controls[4]).toHaveAttribute('href', '/ler/next');

    rerender(
      <MemoryRouter>
        <ReaderToolRail {...props} hasChapters={false} />
      </MemoryRouter>,
    );
    const singleFileControls = Array.from(
      screen
        .getByRole('toolbar', { name: READER_CONTROLS_LABELS.tools })
        .querySelectorAll('a, button'),
    );
    expect(singleFileControls.map((el) => el.getAttribute('aria-label'))).toEqual([
      READER_CONTROLS_LABELS.settings,
      READER_CONTROLS_LABELS.fullscreen,
    ]);
  });
});
