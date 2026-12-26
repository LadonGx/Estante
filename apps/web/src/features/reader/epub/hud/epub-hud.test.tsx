import { useState } from 'react';
import type { ReactElement } from 'react';
import { fireEvent, render as renderBare, screen, within } from '@testing-library/react';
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
import { workPath } from '../../../../app/routes';
import { mockViewport } from '../../../../app/test-utils';
import { EPUB_LABELS, EPUB_SHORTCUTS, READER_LABELS } from '../../../../constants/labels';
import type { ReaderSession } from '../../../../data/repos';
import type { EpubPanel, EpubTocItem } from '../types';
import { EpubHud, type EpubHudProps } from './epub-hud';
import progressChipStyles from './progress-chip.module.css';

/** The appearance sheet tells a failed save through a toast. */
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
    title: 'Caderno do Farol',
    sortTitle: 'caderno do farol',
    seriesKey: null,
    kind: 'book',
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
    fileName: `caderno-vol-0${index}.epub`,
    format: 'epub',
    originalFormat: 'epub',
    sizeBytes: 2048,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `blob-${index}`,
    coverKey: null,
    label: `Vol. ${index}`,
    title: null,
    number: index,
    volume: index,
    sortIndex: index,
    pageCount: null,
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

function makeSession(fileCount = 2, overrides: Partial<ReaderSession> = {}): ReaderSession {
  const work = overrides.work ?? makeWork();
  const files =
    overrides.files ??
    Array.from({ length: fileCount }, (_, index) =>
      makeFile(work.id, index + 1, { title: `Livro ${index + 1}` }),
    );
  const file = overrides.file ?? files[0]!;
  const progress = overrides.progress ?? [
    makeProgress(work.id, file.id, {
      completed: false,
      fraction: 0.35,
      locator: { type: 'epub', cfi: 'epubcfi(/6/4!/4/2)', fraction: 0.35 },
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

const SAMPLE_TOC: EpubTocItem[] = [
  {
    label: 'Parte I',
    href: 'part1.xhtml',
    subitems: [
      { label: 'Capítulo 1 — A Chegada', href: 'ch1.xhtml' },
      { label: 'Capítulo 2 — O Mapa', href: 'ch2.xhtml' },
    ],
  },
  {
    label: 'Parte II',
    href: 'part2.xhtml',
    subitems: [{ label: 'Capítulo 3 — A Travessia', href: 'ch3.xhtml' }],
  },
];

function renderHud(overrides: Partial<EpubHudProps> = {}) {
  const session = overrides.session ?? makeSession(2);
  const props: EpubHudProps = {
    visible: true,
    session,
    toc: SAMPLE_TOC,
    currentTocHref: 'ch1.xhtml',
    chapterLabel: 'Capítulo 1 — A Chegada',
    fraction: 0.42,
    isFixedLayout: false,
    panel: 'none',
    onPanelChange: vi.fn(),
    onTocSelect: vi.fn(),
    isFullscreen: false,
    fullscreenSupported: true,
    onToggleFullscreen: vi.fn(),
    ...overrides,
  };

  const result = render(
    <MemoryRouter>
      <EpubHud {...props} />
    </MemoryRouter>,
  );

  return { ...result, props };
}

function ControlledEpubHud({
  session,
  toc = SAMPLE_TOC,
  initialPanel = 'none',
  onPanelChangeSpy,
  onTocSelectSpy = vi.fn(),
}: {
  session: ReaderSession;
  toc?: EpubTocItem[];
  initialPanel?: EpubPanel;
  onPanelChangeSpy: (panel: EpubPanel) => void;
  onTocSelectSpy?: (href: string) => void;
}): ReactElement {
  const [panel, setPanel] = useState<EpubPanel>(initialPanel);

  return (
    <MemoryRouter>
      <EpubHud
        visible
        session={session}
        toc={toc}
        currentTocHref="ch2.xhtml"
        chapterLabel="Capítulo 2 — O Mapa"
        fraction={0.5}
        isFixedLayout={false}
        panel={panel}
        onPanelChange={(next) => {
          onPanelChangeSpy(next);
          setPanel(next);
        }}
        onTocSelect={onTocSelectSpy}
        isFullscreen={false}
        fullscreenSupported
        onToggleFullscreen={vi.fn()}
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('EpubHud — top chips and tool rail visibility rules', () => {
  it('renders title, FileNavigator and all desktop tools for a multi-file reflowable book', () => {
    const onToggleFullscreen = vi.fn();
    const { rerender, props } = renderHud({
      session: makeSession(3),
      isFullscreen: false,
      fullscreenSupported: true,
      onToggleFullscreen,
    });

    expect(screen.getByText('Caderno do Farol')).toBeInTheDocument();
    expect(screen.getByText('Vol. 1')).toBeInTheDocument();
    expect(screen.queryByText(/\.epub/i)).toBeNull();

    const toolbar = screen.getByRole('toolbar', { name: READER_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');

    const controls = Array.from(toolbar.querySelectorAll('a, button'));
    expect(controls.map((el) => el.getAttribute('aria-label'))).toEqual([
      READER_LABELS.back,
      EPUB_LABELS.toc,
      READER_LABELS.files,
      EPUB_LABELS.appearance,
      READER_LABELS.fullscreen,
      READER_LABELS.shortcuts,
    ]);

    expect(controls[0]).toHaveAttribute('href', workPath(props.session.work.id));

    const appearanceButton = screen.getByRole('button', { name: EPUB_LABELS.appearance });
    expect(within(appearanceButton).getByText(EPUB_LABELS.appearanceIcon)).toBeInTheDocument();

    const fsButton = screen.getByRole('button', { name: READER_LABELS.fullscreen });
    expect(fsButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(fsButton);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <EpubHud {...props} isFullscreen />
      </MemoryRouter>,
    );
    const exitFsButton = screen.getByRole('button', { name: READER_LABELS.exitFullscreen });
    expect(exitFsButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides FileNavigator, Arquivos button and FilesDrawer when the work has only 1 file', () => {
    renderHud({ session: makeSession(1), panel: 'files' });

    expect(screen.getByText('Caderno do Farol')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: READER_LABELS.previousFile })).toBeNull();
    expect(screen.queryByRole('button', { name: READER_LABELS.nextFile })).toBeNull();
    expect(screen.queryByRole('button', { name: READER_LABELS.files })).toBeNull();
    expect(screen.queryByRole('dialog', { name: READER_LABELS.files })).toBeNull();
  });

  it('hides Aparência button and sheet for fixed-layout books', () => {
    renderHud({ isFixedLayout: true, panel: 'appearance' });

    expect(screen.queryByRole('button', { name: EPUB_LABELS.appearance })).toBeNull();
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.appearance })).toBeNull();
  });

  it('hides Tela cheia button when fullscreenSupported is false', () => {
    renderHud({ fullscreenSupported: false });

    expect(screen.queryByRole('button', { name: READER_LABELS.fullscreen })).toBeNull();
    expect(screen.queryByRole('button', { name: READER_LABELS.exitFullscreen })).toBeNull();
  });

  it('switches to a horizontal bottom row and hides Atalhos on mobile', () => {
    mockViewport(false);
    renderHud({ session: makeSession(2) });

    const toolbar = screen.getByRole('toolbar', { name: READER_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'horizontal');
    const labels = Array.from(toolbar.querySelectorAll('a, button')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      READER_LABELS.back,
      EPUB_LABELS.toc,
      READER_LABELS.files,
      EPUB_LABELS.appearance,
      READER_LABELS.fullscreen,
    ]);
    expect(screen.queryByRole('button', { name: READER_LABELS.shortcuts })).toBeNull();
  });
});

describe('EpubHud — panel toggling and aria-expanded', () => {
  it('toggles each panel, updates aria-expanded, closes on second click, and restores focus', () => {
    const session = makeSession(2);
    const onPanelChangeSpy = vi.fn();

    render(<ControlledEpubHud session={session} onPanelChangeSpy={onPanelChangeSpy} />);

    const cases: Array<{
      triggerLabel: string;
      panel: Exclude<EpubPanel, 'none'>;
      title: string;
    }> = [
      { triggerLabel: EPUB_LABELS.toc, panel: 'toc', title: EPUB_LABELS.toc },
      { triggerLabel: READER_LABELS.files, panel: 'files', title: READER_LABELS.files },
      {
        triggerLabel: EPUB_LABELS.appearance,
        panel: 'appearance',
        title: EPUB_LABELS.appearance,
      },
      {
        triggerLabel: READER_LABELS.shortcuts,
        panel: 'shortcuts',
        title: READER_LABELS.shortcuts,
      },
    ];

    for (const item of cases) {
      const trigger = screen.getByRole('button', { name: item.triggerLabel });
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      trigger.focus();

      // First click opens
      fireEvent.click(trigger);
      expect(onPanelChangeSpy).toHaveBeenLastCalledWith(item.panel);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');

      const dialog = screen.getByRole('dialog', { name: item.title });
      expect(dialog).toHaveAttribute('aria-modal', 'false');
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Clicking the active trigger again closes it
      fireEvent.click(trigger);
      expect(onPanelChangeSpy).toHaveBeenLastCalledWith('none');
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('dialog', { name: item.title })).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
  });

  it('uses bottom sheet placement below 768 px for TOC, Arquivos and Aparência', () => {
    mockViewport(false);
    const { rerender, props } = renderHud({ panel: 'toc' });
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.toc })).toHaveAttribute(
      'data-placement',
      'bottom',
    );

    rerender(
      <MemoryRouter>
        <EpubHud {...props} panel="files" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('dialog', { name: READER_LABELS.files })).toHaveAttribute(
      'data-placement',
      'bottom',
    );

    rerender(
      <MemoryRouter>
        <EpubHud {...props} panel="appearance" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.appearance })).toHaveAttribute(
      'data-placement',
      'bottom',
    );
  });
});

describe('EpubHud — TocDrawer', () => {
  it('renders nested lists, highlights current chapter, scrolls it into view, and selects + closes on click', () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;

    const callOrder: string[] = [];
    const onTocSelect = vi.fn((href: string) => {
      callOrder.push(`select:${href}`);
    });
    const onPanelChange = vi.fn((next: EpubPanel) => {
      callOrder.push(`panel:${next}`);
    });

    renderHud({
      panel: 'toc',
      toc: SAMPLE_TOC,
      currentTocHref: 'ch2.xhtml',
      onTocSelect,
      onPanelChange,
    });

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.toc });
    const nav = within(dialog).getByRole('navigation', { name: EPUB_LABELS.toc });
    const lists = nav.querySelectorAll('ol');
    expect(lists.length).toBeGreaterThanOrEqual(3); // root + 2 nested sublists

    const currentItem = within(nav).getByRole('button', { name: 'Capítulo 2 — O Mapa' });
    expect(currentItem).toHaveAttribute('aria-current', 'true');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });

    const otherItem = within(nav).getByRole('button', { name: 'Capítulo 3 — A Travessia' });
    expect(otherItem).not.toHaveAttribute('aria-current');

    fireEvent.click(otherItem);
    expect(onTocSelect).toHaveBeenCalledWith('ch3.xhtml');
    expect(onPanelChange).toHaveBeenCalledWith('none');
    expect(callOrder).toEqual(['select:ch3.xhtml', 'panel:none']);
  });

  it('shows the empty TOC message when toc is empty', () => {
    renderHud({ panel: 'toc', toc: [], currentTocHref: null });

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.toc });
    expect(within(dialog).getByText(EPUB_LABELS.emptyToc)).toBeInTheDocument();
    expect(within(dialog).queryByRole('navigation')).toBeNull();
  });
});

describe('EpubHud — AppearanceSheet and EpubShortcutsOverlay', () => {
  it('renders AppearanceSheet with text settings only and closes on Concluir', () => {
    const work = makeWork();
    const readerSettings: ReaderSettings = {
      id: newId(),
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      ownerId: null,
      workId: work.id,
      visual: { ...DEFAULT_READER_SETTINGS.visual },
      text: {
        ...DEFAULT_READER_SETTINGS.text,
        theme: 'sepia',
        font: 'sans',
        fontSize: 120,
        columnWidthCh: 60,
      },
    };
    const onPanelChange = vi.fn();

    renderHud({
      session: makeSession(1, { work, readerSettings }),
      panel: 'appearance',
      onPanelChange,
    });

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.appearance });
    expect(dialog).toHaveAttribute('data-placement', 'side');
    expect(within(dialog).getByRole('radiogroup', { name: 'Tema' })).toBeInTheDocument();
    expect(within(dialog).getByRole('radiogroup', { name: 'Fonte' })).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Tamanho da fonte' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Largura da coluna')).toBeInTheDocument();

    expect(within(dialog).getByRole('radio', { name: 'Sépia' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(dialog).getByRole('radio', { name: 'Sem serifa' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // Visual-only controls must not appear
    expect(within(dialog).queryByRole('radiogroup', { name: 'Modo de leitura' })).toBeNull();
    expect(within(dialog).queryByRole('radiogroup', { name: 'Direção de leitura' })).toBeNull();
    expect(within(dialog).queryByRole('radiogroup', { name: 'Tamanho da imagem' })).toBeNull();
    expect(within(dialog).queryByRole('radiogroup', { name: 'Fundo do leitor' })).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: READER_LABELS.done }));
    expect(onPanelChange).toHaveBeenCalledWith('none');
  });

  it('renders every EPUB shortcut in EpubShortcutsOverlay', () => {
    renderHud({ panel: 'shortcuts' });

    const dialog = screen.getByRole('dialog', { name: READER_LABELS.shortcuts });
    const list = dialog.querySelector('dl');
    expect(list).not.toBeNull();

    for (const shortcut of EPUB_SHORTCUTS) {
      const keyEl = within(list!).getByText(shortcut.keys);
      expect(keyEl.tagName).toBe('KBD');
      expect(within(list!).getByText(shortcut.description)).toBeInTheDocument();
    }
  });
});

describe('EpubHud — ProgressChip', () => {
  it('renders chapter + rounded percentage with mono percent span, aria-label and no live region', () => {
    renderHud({ chapterLabel: 'Capítulo 1', fraction: 0.426 });

    const chip = document.querySelector(`[aria-label="${EPUB_LABELS.progress}"]`);
    expect(chip).not.toBeNull();
    expect(chip).toHaveTextContent('Capítulo 1 · 43%');
    expect(chip).not.toHaveAttribute('role', 'status');
    expect(chip).not.toHaveAttribute('aria-live');

    const chapterEl = within(chip as HTMLElement).getByText('Capítulo 1');
    const percentEl = within(chip as HTMLElement).getByText('43%');
    expect(progressChipStyles.chapter).toBeDefined();
    expect(progressChipStyles.percent).toBeDefined();
    expect(chapterEl).toHaveClass(progressChipStyles.chapter!);
    expect(percentEl).toHaveClass(progressChipStyles.percent!);
  });

  it('omits chapter when chapterLabel is null and clamps out-of-range fractions', () => {
    const { rerender, props } = renderHud({ chapterLabel: null, fraction: -0.25 });
    const chip = document.querySelector(`[aria-label="${EPUB_LABELS.progress}"]`);
    expect(chip).toHaveTextContent('0%');
    expect(within(chip as HTMLElement).getByText('0%')).toHaveClass(progressChipStyles.percent!);

    rerender(
      <MemoryRouter>
        <EpubHud {...props} chapterLabel="Epílogo" fraction={1.34} />
      </MemoryRouter>,
    );
    expect(chip).toHaveTextContent('Epílogo · 100%');
    expect(within(chip as HTMLElement).getByText('100%')).toHaveClass(progressChipStyles.percent!);

    rerender(
      <MemoryRouter>
        <EpubHud {...props} chapterLabel="   " fraction={Number.NaN} />
      </MemoryRouter>,
    );
    expect(chip).toHaveTextContent('0%');
    expect(within(chip as HTMLElement).getByText('0%')).toHaveClass(progressChipStyles.percent!);
  });
});

describe('EpubHud — hidden state', () => {
  it('marks chips inert and aria-hidden when hidden while keeping an open panel interactive', () => {
    const onPanelChange = vi.fn();
    renderHud({ visible: false, panel: 'appearance', onPanelChange });

    const chips = screen.getByTestId('epub-hud-chips');
    expect(chips).toHaveAttribute('inert');
    expect(chips).toHaveAttribute('aria-hidden', 'true');

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.appearance });
    expect(chips.contains(dialog)).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: READER_LABELS.done }));
    expect(onPanelChange).toHaveBeenCalledWith('none');
  });

  it('moves focus out of the chips when the HUD hides', () => {
    const { rerender, props } = renderHud({ visible: true });

    const tocButton = screen.getByRole('button', { name: EPUB_LABELS.toc });
    tocButton.focus();
    expect(tocButton).toHaveFocus();

    rerender(
      <MemoryRouter>
        <EpubHud {...props} visible={false} />
      </MemoryRouter>,
    );

    expect(tocButton).not.toHaveFocus();
    expect(screen.getByTestId('epub-hud-chips').contains(document.activeElement)).toBe(false);
  });
});
