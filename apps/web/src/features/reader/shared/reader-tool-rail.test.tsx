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

describe('ReaderToolRail automatic reading button', () => {
  const tool = (overrides: Partial<NonNullable<ReaderToolRailProps['autoRead']>> = {}) => ({
    running: false,
    disabled: false,
    seconds: null,
    onToggle: vi.fn(),
    ...overrides,
  });
  const names = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('a, button')).map((el) => el.getAttribute('aria-label'));
  const start = READER_CONTROLS_LABELS.autoReadStart;

  it.each([
    ['desktop', READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeSingle)],
    ['tablet', READER_CONTROLS_LABELS.readingModeCurrent(READER_CONTROLS_LABELS.modeSingle)],
    ['phone-landscape', READER_CONTROLS_LABELS.chapters],
    ['phone', READER_CONTROLS_LABELS.chapters],
  ] as const)('sits in the %s layout right after "%s"', (layout, before) => {
    const { container } = renderRail({
      layout,
      // A phone lying down or standing has no mode button.
      mode: layout === 'phone-landscape' || layout === 'phone' ? undefined : modeTool(),
      autoRead: tool(),
    });
    const order = names(container);
    expect(order.indexOf(start)).toBe(order.indexOf(before) + 1);
    const after = order[order.indexOf(start) + 1];
    expect([READER_CONTROLS_LABELS.settings, READER_CONTROLS_LABELS.fullscreen]).toContain(after);
  });

  function modeTool() {
    return {
      current: 'single' as const,
      label: READER_CONTROLS_LABELS.modeSingle,
      onCycle: vi.fn(),
    };
  }

  it('is ▶ stopped and ⏸ running, with name, pressed state and the (P) tooltip', () => {
    const stopped = tool();
    const { rerender, props } = renderRail({ autoRead: stopped });
    const button = screen.getByRole('button', { name: start });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveTextContent(`${start} (P)`);
    fireEvent.click(button);
    expect(stopped.onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <ReaderToolRail {...props} autoRead={tool({ running: true })} />
      </MemoryRouter>,
    );
    const running = screen.getByRole('button', { name: READER_CONTROLS_LABELS.autoReadStop });
    expect(running).toHaveAttribute('aria-pressed', 'true');
    expect(running).not.toHaveAttribute('aria-describedby');
  });

  it('shows the seconds while counting, described but not announced', () => {
    renderRail({ autoRead: tool({ running: true, seconds: 7 }) });
    const button = screen.getByRole('button', { name: READER_CONTROLS_LABELS.autoReadStop });
    expect(button).toHaveAccessibleDescription(READER_CONTROLS_LABELS.autoReadCountdown(7));
    expect(button.querySelector('[aria-hidden="true"]:not(svg)')).toHaveTextContent('7');
    expect(button.closest('[aria-live]')).toBeNull();
    expect(button.querySelector('[aria-live], [role="status"], [role="timer"]')).toBeNull();
  });

  it('is disabled when there is nothing left to read', () => {
    const disabled = tool({ disabled: true });
    renderRail({ autoRead: disabled });
    const button = screen.getByRole('button', { name: start });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(disabled.onToggle).not.toHaveBeenCalled();
  });
});

describe('ReaderToolRail for EPUB and PDF', () => {
  const names = () =>
    Array.from(screen.getByRole('toolbar').querySelectorAll('a, button')).map((el) =>
      el.getAttribute('aria-label'),
    );
  const { contents, files, appearance, fullscreen, shortcuts, previousEntry, nextEntry } =
    READER_CONTROLS_LABELS;
  const steps = () => ({
    previous: { label: previousEntry, onPress: vi.fn() },
    next: { label: nextEntry, onPress: vi.fn(), disabled: true },
  });
  const epub: Partial<ReaderToolRailProps> = {
    hasChapters: undefined,
    chaptersNoun: undefined,
    mode: undefined,
    contents: true,
    files,
    settings: 'appearance',
  };
  const pdf: Partial<ReaderToolRailProps> = { ...epub, settings: null };

  it.each(['desktop', 'tablet'] as const)('orders the EPUB rail on %s', (layout) => {
    renderRail({ ...epub, layout, phoneSteps: steps() });

    expect(names()).toEqual([contents, files, appearance, fullscreen, shortcuts]);
    expect(screen.getByText(`${contents} (T)`)).toBeInTheDocument();
    expect(screen.getByText(`${files} (C)`)).toBeInTheDocument();
    expect(screen.getByText(`${appearance} (S)`)).toBeInTheDocument();
    expect(screen.getByText(READER_CONTROLS_LABELS.appearanceIcon)).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('leaves the shortcuts out of a phone lying down', () => {
    renderRail({ ...epub, layout: 'phone-landscape' });

    expect(names()).toEqual([contents, files, appearance, fullscreen]);
  });

  it('puts the previous and next entries at the ends of the row of a standing phone', () => {
    const phoneSteps = steps();
    renderRail({ ...epub, layout: 'phone', phoneSteps });

    expect(names()).toEqual([previousEntry, contents, files, appearance, fullscreen, nextEntry]);
    fireEvent.click(screen.getByRole('button', { name: previousEntry }));
    expect(phoneSteps.previous.onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: nextEntry })).toBeDisabled();
  });

  it('has no contents, arrows nor files tool without a table of contents and with one file', () => {
    renderRail({ ...epub, layout: 'phone', contents: false, files: null, phoneSteps: null });

    expect(names()).toEqual([appearance, fullscreen]);
  });

  it('orders the PDF rail, without appearance', () => {
    renderRail(pdf);

    expect(names()).toEqual([contents, files, fullscreen, shortcuts]);
  });

  it('gives the row of a standing phone the zoom of the PDF before fullscreen', () => {
    renderRail({ ...pdf, layout: 'phone', phoneMiddle: <button aria-label="Zoom">100%</button> });

    expect(names()).toEqual([contents, files, 'Zoom', fullscreen]);
  });

  it('opens the panel of each tool and says which one is open', () => {
    const onTogglePanel = vi.fn();
    renderRail({ ...epub, activePanel: 'contents', onTogglePanel });

    expect(screen.getByRole('button', { name: contents })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: files })).toHaveAttribute('aria-expanded', 'false');
    for (const name of [contents, files, appearance]) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
    expect(onTogglePanel.mock.calls).toEqual([['contents'], ['files'], ['settings']]);
  });
});
