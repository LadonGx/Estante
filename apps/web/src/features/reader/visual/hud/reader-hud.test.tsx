import { useState } from 'react';
import type { ReactElement } from 'react';
import {
  createEvent,
  fireEvent,
  render as renderBare,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '../../../../ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_READER_SETTINGS,
  newId,
  type Progress,
  type ReaderSettings,
  type Work,
  type WorkFile,
  defaultWorkFields,
} from '@estante/shared';
import { readerPath, workPath } from '../../../../app/routes';
import { mockViewport } from '../../../../app/test-utils';
import { READER_LABELS, READER_SHORTCUTS } from '../../../../constants/labels';
import type { ReaderSession } from '../../../../data/repos';
import type { ReaderPanel } from '../types';
import { ReaderHud, type ReaderHudProps } from './reader-hud';

/** The settings sheet tells a failed save through a toast. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: ToastProvider });

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    title: 'Crônicas da Neblina',
    sortTitle: 'cronicas da neblina',
    seriesKey: null,
    kind: 'manga',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    ...overrides,
  };
}

function makeFile(workId: string, index: number, overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    fileName: `cronicas-cap-0${index}.cbz`,
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `blob-${index}`,
    coverKey: null,
    label: `Cap. ${index}`,
    title: null,
    number: index,
    volume: null,
    sortIndex: index,
    pageCount: 32,
    importedAt: NOW,
    ...overrides,
  };
}

function makeProgress(
  workId: string,
  workFileId: string,
  overrides: Partial<Progress> = {},
): Progress {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    workFileId,
    locator: null,
    fraction: 0,
    completed: false,
    lastReadAt: NOW,
    ...overrides,
  };
}

function makeSession(overrides: Partial<ReaderSession> = {}): ReaderSession {
  const work = overrides.work ?? makeWork();
  const files = overrides.files ?? [
    makeFile(work.id, 1, { title: 'A Torre' }),
    makeFile(work.id, 2, { title: 'Cap. 2' }),
    makeFile(work.id, 3, { title: 'A Bússola' }),
  ];
  const file = overrides.file ?? files[1]!;
  const progress = overrides.progress ?? [
    makeProgress(work.id, files[0]!.id, { completed: true, fraction: 1, locator: null }),
    makeProgress(work.id, files[1]!.id, {
      completed: false,
      fraction: 14 / 32,
      locator: { type: 'cbz', pageIndex: 13, total: 32 },
    }),
  ];
  return {
    work,
    files,
    file,
    progress,
    readerSettings: overrides.readerSettings ?? null,
  };
}

function stubFullscreenEnabled(enabled: boolean): void {
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    value: enabled,
  });
}

function renderHud(overrides: Partial<ReaderHudProps> = {}) {
  const session = overrides.session ?? makeSession();
  const props: ReaderHudProps = {
    visible: true,
    session,
    pageIndex: 13,
    total: 32,
    onPageChange: vi.fn(),
    panel: 'none',
    onPanelChange: vi.fn(),
    isFullscreen: false,
    onToggleFullscreen: vi.fn(),
    ...overrides,
  };

  const result = render(
    <MemoryRouter>
      <ReaderHud {...props} />
    </MemoryRouter>,
  );

  return { ...result, props };
}

function ControlledHud({
  session,
  initialPanel = 'none',
  onPanelChangeSpy,
}: {
  session: ReaderSession;
  initialPanel?: ReaderPanel;
  onPanelChangeSpy: (panel: ReaderPanel) => void;
}): ReactElement {
  const [panel, setPanel] = useState<ReaderPanel>(initialPanel);

  return (
    <MemoryRouter>
      <ReaderHud
        visible
        session={session}
        pageIndex={0}
        total={20}
        onPageChange={vi.fn()}
        panel={panel}
        onPanelChange={(next) => {
          onPanelChangeSpy(next);
          setPanel(next);
        }}
        isFullscreen={false}
        onToggleFullscreen={vi.fn()}
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  mockViewport(true);
  stubFullscreenEnabled(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ReaderHud — vertical page slider', () => {
  it('exposes vertical slider ARIA attributes and tooltip text', () => {
    renderHud({ pageIndex: 13, total: 32 });

    const slider = screen.getByRole('slider', { name: READER_LABELS.pageSlider });
    expect(slider).toHaveAttribute('aria-orientation', 'vertical');
    expect(slider).toHaveAttribute('aria-valuemin', '1');
    expect(slider).toHaveAttribute('aria-valuemax', '32');
    expect(slider).toHaveAttribute('aria-valuenow', '14');
    expect(slider).toHaveAttribute('aria-valuetext', '14 / 32');
    expect(screen.getByText('14 / 32')).toBeInTheDocument();
  });

  it('handles keyboard navigation and calls preventDefault and stopPropagation', () => {
    const onPageChange = vi.fn();
    const parentKeyDown = vi.fn();

    render(
      <div onKeyDown={parentKeyDown}>
        <MemoryRouter>
          <ReaderHud
            visible
            session={makeSession()}
            pageIndex={15}
            total={32}
            onPageChange={onPageChange}
            panel="none"
            onPanelChange={vi.fn()}
            isFullscreen={false}
            onToggleFullscreen={vi.fn()}
          />
        </MemoryRouter>
      </div>,
    );

    const slider = screen.getByRole('slider', { name: READER_LABELS.pageSlider });
    const cases: Array<[string, number]> = [
      ['ArrowUp', 14],
      ['ArrowLeft', 14],
      ['ArrowDown', 16],
      ['ArrowRight', 16],
      ['Home', 0],
      ['End', 31],
      ['PageUp', 5],
      ['PageDown', 25],
    ];

    for (const [key, expectedPage] of cases) {
      onPageChange.mockClear();
      parentKeyDown.mockClear();
      const event = createEvent.keyDown(slider, { key });
      fireEvent(slider, event);
      expect(event.defaultPrevented).toBe(true);
      expect(parentKeyDown).not.toHaveBeenCalled();
      expect(onPageChange).toHaveBeenCalledWith(expectedPage);
    }
  });

  it('uses segmented track up to 40 pages and continuous track from 41 pages', () => {
    const { rerender, props } = renderHud({ pageIndex: 5, total: 40 });
    const segmented = screen.getByRole('slider', { name: READER_LABELS.pageSlider });
    expect(segmented).toHaveAttribute('data-track-mode', 'segmented');
    expect(segmented.querySelectorAll('[data-segment="true"]')).toHaveLength(40);

    rerender(
      <MemoryRouter>
        <ReaderHud {...props} pageIndex={5} total={41} />
      </MemoryRouter>,
    );
    const continuous = screen.getByRole('slider', { name: READER_LABELS.pageSlider });
    expect(continuous).toHaveAttribute('data-track-mode', 'continuous');
    expect(continuous.querySelectorAll('[data-segment="true"]')).toHaveLength(0);
  });

  it('keeps top as the first page and bottom as the last page in both RTL and LTR', () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      const work = makeWork({ kind: direction === 'rtl' ? 'manga' : 'comic' });
      const readerSettings: ReaderSettings = {
        id: newId(),
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        ownerId: null,
        workId: work.id,
        visual: { ...DEFAULT_READER_SETTINGS.visual, direction },
        text: { ...DEFAULT_READER_SETTINGS.text },
      };
      const session = makeSession({ work, readerSettings });
      const onPageChange = vi.fn();

      const { unmount } = renderHud({ session, pageIndex: 10, total: 21, onPageChange });
      const slider = screen.getByRole('slider', { name: READER_LABELS.pageSlider });
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 300,
        left: 0,
        right: 16,
        width: 16,
        height: 200,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });

      // Top of track (and beyond top, clamped) → page 0 (first page)
      fireEvent.pointerDown(slider, { button: 0, clientY: 80, pointerId: 1 });
      expect(onPageChange).toHaveBeenLastCalledWith(0);

      // Dragging to bottom of track (and beyond bottom, clamped) → last page (20)
      fireEvent.pointerMove(slider, { clientY: 340, pointerId: 1 });
      expect(onPageChange).toHaveBeenLastCalledWith(20);
      fireEvent.pointerUp(slider, { pointerId: 1 });

      // ArrowUp always moves toward page 0
      onPageChange.mockClear();
      fireEvent.keyDown(slider, { key: 'ArrowUp' });
      expect(onPageChange).toHaveBeenCalledWith(9);

      unmount();
    }
  });
});

describe('ReaderHud — title chip and file navigator', () => {
  it('renders work title and navigates a 3-file work with disabled ends and no file extension', () => {
    const base = makeSession();
    const [file1, file2, file3] = base.files;

    // First file: previous disabled, next links to file 2
    const { rerender, props } = renderHud({
      session: { ...base, file: file1! },
    });
    expect(screen.getByText('Crônicas da Neblina')).toBeInTheDocument();
    expect(screen.getByText('Cap. 1')).toBeInTheDocument();
    expect(screen.queryByText(/\.cbz/i)).toBeNull();
    expect(screen.getByText('1').parentElement).toHaveTextContent('1/3');

    const prevAtStart = screen.getByRole('button', { name: READER_LABELS.previousFile });
    expect(prevAtStart).toBeDisabled();
    expect(screen.getByRole('link', { name: READER_LABELS.nextFile })).toHaveAttribute(
      'href',
      readerPath(file2!.id),
    );

    // Middle file: both previous and next are links
    rerender(
      <MemoryRouter>
        <ReaderHud {...props} session={{ ...base, file: file2! }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Cap. 2')).toBeInTheDocument();
    expect(screen.getByText('2').parentElement).toHaveTextContent('2/3');
    expect(screen.getByRole('link', { name: READER_LABELS.previousFile })).toHaveAttribute(
      'href',
      readerPath(file1!.id),
    );
    expect(screen.getByRole('link', { name: READER_LABELS.nextFile })).toHaveAttribute(
      'href',
      readerPath(file3!.id),
    );

    // Last file: previous links to file 2, next disabled
    rerender(
      <MemoryRouter>
        <ReaderHud {...props} session={{ ...base, file: file3! }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Cap. 3')).toBeInTheDocument();
    expect(screen.getByText('3').parentElement).toHaveTextContent('3/3');
    expect(screen.getByRole('link', { name: READER_LABELS.previousFile })).toHaveAttribute(
      'href',
      readerPath(file2!.id),
    );
    expect(screen.getByRole('button', { name: READER_LABELS.nextFile })).toBeDisabled();
  });
});

describe('ReaderHud — tool rail', () => {
  it('renders desktop tools in order with accessible names and fullscreen pressed state', () => {
    const onToggleFullscreen = vi.fn();
    const { rerender, props } = renderHud({ isFullscreen: false, onToggleFullscreen });

    const toolbar = screen.getByRole('toolbar', { name: READER_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');

    const controls = Array.from(toolbar.querySelectorAll('a, button'));
    expect(controls.map((el) => el.getAttribute('aria-label'))).toEqual([
      READER_LABELS.back,
      READER_LABELS.files,
      READER_LABELS.fullscreen,
      READER_LABELS.settings,
      READER_LABELS.shortcuts,
    ]);

    expect(controls[0]).toHaveAttribute('href', workPath(props.session.work.id));
    const fsButton = screen.getByRole('button', { name: READER_LABELS.fullscreen });
    expect(fsButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(fsButton);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <ReaderHud {...props} isFullscreen />
      </MemoryRouter>,
    );
    const exitFsButton = screen.getByRole('button', { name: READER_LABELS.exitFullscreen });
    expect(exitFsButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides the fullscreen button when document.fullscreenEnabled is false', () => {
    stubFullscreenEnabled(false);
    renderHud();

    const toolbar = screen.getByRole('toolbar', { name: READER_LABELS.tools });
    const labels = Array.from(toolbar.querySelectorAll('a, button')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      READER_LABELS.back,
      READER_LABELS.files,
      READER_LABELS.settings,
      READER_LABELS.shortcuts,
    ]);
  });

  it('switches to a horizontal bottom row and hides Atalhos on mobile', () => {
    mockViewport(false);
    renderHud();

    const toolbar = screen.getByRole('toolbar', { name: READER_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'horizontal');
    const labels = Array.from(toolbar.querySelectorAll('a, button')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      READER_LABELS.back,
      READER_LABELS.files,
      READER_LABELS.fullscreen,
      READER_LABELS.settings,
    ]);
    expect(screen.queryByRole('button', { name: READER_LABELS.shortcuts })).toBeNull();
  });
});

describe('ReaderHud — panels, focus and layouts', () => {
  it('opens and closes each panel via onPanelChange, moving focus in and back to the opener', () => {
    const session = makeSession();
    const onPanelChangeSpy = vi.fn();

    render(<ControlledHud session={session} onPanelChangeSpy={onPanelChangeSpy} />);

    const panelCases: Array<{
      triggerLabel: string;
      panel: Exclude<ReaderPanel, 'none'>;
      title: string;
    }> = [
      { triggerLabel: READER_LABELS.files, panel: 'files', title: READER_LABELS.files },
      { triggerLabel: READER_LABELS.settings, panel: 'settings', title: READER_LABELS.settings },
      { triggerLabel: READER_LABELS.shortcuts, panel: 'shortcuts', title: READER_LABELS.shortcuts },
    ];

    for (const item of panelCases) {
      const trigger = screen.getByRole('button', { name: item.triggerLabel });
      trigger.focus();
      expect(document.activeElement).toBe(trigger);

      fireEvent.click(trigger);
      expect(onPanelChangeSpy).toHaveBeenLastCalledWith(item.panel);

      const dialog = screen.getByRole('dialog', { name: item.title });
      expect(dialog).toHaveAttribute('aria-modal', 'false');
      expect(dialog.contains(document.activeElement)).toBe(true);

      const closeButton = within(dialog).getByRole('button', { name: READER_LABELS.close });
      fireEvent.click(closeButton);
      expect(onPanelChangeSpy).toHaveBeenLastCalledWith('none');
      expect(screen.queryByRole('dialog', { name: item.title })).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
  });

  it('renders SettingsSheet with visual-only ReaderSettingsForm and closes on Concluir', () => {
    const onPanelChange = vi.fn();
    renderHud({ panel: 'settings', onPanelChange });

    const dialog = screen.getByRole('dialog', { name: READER_LABELS.settings });
    expect(dialog).toHaveAttribute('data-placement', 'side');
    expect(within(dialog).getByText('Salvo apenas para esta obra.')).toBeInTheDocument();
    expect(within(dialog).getByRole('radiogroup', { name: 'Modo de leitura' })).toBeInTheDocument();
    expect(
      within(dialog).getByRole('radiogroup', { name: 'Direção de leitura' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('radiogroup', { name: 'Tamanho da imagem' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('radiogroup', { name: 'Fundo do leitor' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Restaurar padrões' })).toBeInTheDocument();
    expect(within(dialog).queryByText('Largura da coluna')).toBeNull();
    expect(within(dialog).queryByText('Tamanho da fonte')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: READER_LABELS.done }));
    expect(onPanelChange).toHaveBeenCalledWith('none');
  });

  it('uses bottom sheet placement below 768 px for settings and files drawer', () => {
    mockViewport(false);
    const { rerender, props } = renderHud({ panel: 'settings' });
    expect(screen.getByRole('dialog', { name: READER_LABELS.settings })).toHaveAttribute(
      'data-placement',
      'bottom',
    );

    rerender(
      <MemoryRouter>
        <ReaderHud {...props} panel="files" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('dialog', { name: READER_LABELS.files })).toHaveAttribute(
      'data-placement',
      'bottom',
    );
  });

  it('renders FilesDrawer with current file highlighted, scrollIntoView, subtitles and all three read states', () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;

    const session = makeSession();
    renderHud({ panel: 'files', session });

    const dialog = screen.getByRole('dialog', { name: READER_LABELS.files });
    const links = within(dialog).getAllByRole('link');
    expect(links).toHaveLength(3);

    // File 1: completed + distinct metadata title
    expect(links[0]).toHaveAttribute('href', readerPath(session.files[0]!.id));
    expect(links[0]).not.toHaveAttribute('aria-current');
    expect(within(links[0]!).getByText('Cap. 1')).toBeInTheDocument();
    expect(within(links[0]!).getByText('A Torre')).toBeInTheDocument();
    expect(within(links[0]!).getByRole('img', { name: 'Lido' })).toBeInTheDocument();

    // File 2: current + in-progress + subtitle identical to label is omitted
    expect(links[1]).toHaveAttribute('href', readerPath(session.files[1]!.id));
    expect(links[1]).toHaveAttribute('aria-current', 'page');
    expect(within(links[1]!).getByText(READER_LABELS.currentFile)).toBeInTheDocument();
    expect(within(links[1]!).getAllByText('Cap. 2')).toHaveLength(1);
    expect(within(links[1]!).getByText('Pág. 14 de 32')).toBeInTheDocument();

    // File 3: not-started + distinct metadata title
    expect(links[2]).toHaveAttribute('href', readerPath(session.files[2]!.id));
    expect(links[2]).not.toHaveAttribute('aria-current');
    expect(within(links[2]!).getByText('Cap. 3')).toBeInTheDocument();
    expect(within(links[2]!).getByText('A Bússola')).toBeInTheDocument();
    expect(within(links[2]!).getByRole('img', { name: 'Não lido' })).toBeInTheDocument();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('renders every shortcut in ShortcutsOverlay', () => {
    renderHud({ panel: 'shortcuts' });

    const dialog = screen.getByRole('dialog', { name: READER_LABELS.shortcuts });
    const list = dialog.querySelector('dl');
    expect(list).not.toBeNull();

    for (const shortcut of READER_SHORTCUTS) {
      const keyEl = within(list!).getByText(shortcut.keys);
      expect(keyEl.tagName).toBe('KBD');
      expect(within(list!).getByText(shortcut.description)).toBeInTheDocument();
    }
  });
});

describe('ReaderHud — hidden HUD state', () => {
  it('marks chips inert and aria-hidden when hidden while keeping an open panel interactive', () => {
    const onPanelChange = vi.fn();
    renderHud({ visible: false, panel: 'settings', onPanelChange });

    const chips = screen.getByTestId('reader-hud-chips');
    expect(chips).toHaveAttribute('inert');
    expect(chips).toHaveAttribute('aria-hidden', 'true');

    const dialog = screen.getByRole('dialog', { name: READER_LABELS.settings });
    expect(chips.contains(dialog)).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: READER_LABELS.done }));
    expect(onPanelChange).toHaveBeenCalledWith('none');
  });

  it('moves the focus out of a chip when the HUD hides', () => {
    const session = makeSession();
    const props: ReaderHudProps = {
      visible: true,
      session,
      pageIndex: 13,
      total: 32,
      onPageChange: vi.fn(),
      panel: 'none',
      onPanelChange: vi.fn(),
      isFullscreen: false,
      onToggleFullscreen: vi.fn(),
    };
    const { rerender } = render(
      <MemoryRouter>
        <ReaderHud {...props} />
      </MemoryRouter>,
    );
    const slider = screen.getByRole('slider');
    slider.focus();
    expect(slider).toHaveFocus();

    rerender(
      <MemoryRouter>
        <ReaderHud {...props} visible={false} />
      </MemoryRouter>,
    );

    expect(slider).not.toHaveFocus();
    expect(screen.getByTestId('reader-hud-chips').contains(document.activeElement)).toBe(false);
  });
});
