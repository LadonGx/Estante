import { useState } from 'react';
import type { ReactElement } from 'react';
import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, type Progress, type Work, type WorkFile, defaultWorkFields } from '@estante/shared';
import { workPath } from '../../../../app/routes';
import { mockViewport } from '../../../../app/test-utils';
import {
  EPUB_LABELS,
  PDF_LABELS,
  PDF_SHORTCUTS,
  READER_LABELS,
} from '../../../../constants/labels';
import type { ReaderSession } from '../../../../data/repos';
import type { OutlineItem, PdfPanel } from '../types';
import pageZoomStyles from './page-zoom-chip.module.css';
import { PdfHud, type PdfHudProps } from './pdf-hud';

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    title: 'Manual do Observatório',
    sortTitle: 'manual do observatorio',
    seriesKey: null,
    kind: 'document',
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
    fileName: `manual-parte-0${index}.pdf`,
    format: 'pdf',
    originalFormat: 'pdf',
    sizeBytes: 4096,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `blob-${index}`,
    coverKey: null,
    label: `Parte ${index}`,
    title: null,
    number: index,
    volume: null,
    sortIndex: index,
    pageCount: 300,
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
      makeFile(work.id, index + 1, { title: `Caderno ${index + 1}` }),
    );
  const file = overrides.file ?? files[0]!;
  const progress = overrides.progress ?? [
    makeProgress(work.id, file.id, {
      completed: false,
      fraction: 14 / 300,
      locator: { type: 'pdf', pageNumber: 14, total: 300 },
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

const OUTLINE_CH1: OutlineItem = {
  title: 'Capítulo 1 — Óptica',
  dest: 'ch1',
  url: null,
  items: [],
};

const OUTLINE_CH2_UNRESOLVED: OutlineItem = {
  title: 'Capítulo 2 — Lentes',
  dest: 'missing-dest',
  url: null,
  items: [],
};

const OUTLINE_EXTERNAL: OutlineItem = {
  title: 'Referência externa',
  dest: null,
  url: 'https://example.org/manual',
  items: [],
};

const OUTLINE_NO_TARGET: OutlineItem = {
  title: 'Seção sem destino',
  dest: null,
  url: null,
  items: [],
};

const OUTLINE_UNSAFE_URL: OutlineItem = {
  title: 'Link inseguro',
  dest: null,
  url: 'javascript:alert(1)',
  items: [],
};

const SAMPLE_OUTLINE: OutlineItem[] = [
  {
    title: 'Parte I — Fundamentos',
    dest: ['page-ref-1', { name: 'Fit' }],
    url: null,
    items: [OUTLINE_CH1, OUTLINE_CH2_UNRESOLVED],
  },
  {
    title: 'Parte II — Apêndices',
    dest: 'part2',
    url: null,
    items: [OUTLINE_EXTERNAL, OUTLINE_NO_TARGET, OUTLINE_UNSAFE_URL],
  },
];

function renderHud(overrides: Partial<PdfHudProps> = {}) {
  const session = overrides.session ?? makeSession(2);
  const props: PdfHudProps = {
    visible: true,
    session,
    pageNumber: 14,
    numPages: 300,
    onPageJump: vi.fn(),
    zoom: { mode: 'fit-width' },
    effectivePercent: 100,
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    onZoomReset: vi.fn(),
    outline: SAMPLE_OUTLINE,
    currentOutlineItem: OUTLINE_CH1,
    unresolvedOutline: new Set<OutlineItem>([OUTLINE_CH2_UNRESOLVED]),
    onOutlineSelect: vi.fn(),
    panel: 'none',
    onPanelChange: vi.fn(),
    isFullscreen: false,
    fullscreenSupported: true,
    onToggleFullscreen: vi.fn(),
    ...overrides,
  };

  const result = render(
    <MemoryRouter>
      <PdfHud {...props} />
    </MemoryRouter>,
  );

  return { ...result, props };
}

function ControlledPdfHud({
  session,
  outline = SAMPLE_OUTLINE,
  initialPanel = 'none',
  onPanelChangeSpy,
}: {
  session: ReaderSession;
  outline?: OutlineItem[];
  initialPanel?: PdfPanel;
  onPanelChangeSpy: (panel: PdfPanel) => void;
}): ReactElement {
  const [panel, setPanel] = useState<PdfPanel>(initialPanel);

  return (
    <MemoryRouter>
      <PdfHud
        visible
        session={session}
        pageNumber={14}
        numPages={300}
        onPageJump={vi.fn()}
        zoom={{ mode: 'fit-width' }}
        effectivePercent={100}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onZoomReset={vi.fn()}
        outline={outline}
        currentOutlineItem={OUTLINE_CH1}
        unresolvedOutline={new Set()}
        onOutlineSelect={vi.fn()}
        panel={panel}
        onPanelChange={(next) => {
          onPanelChangeSpy(next);
          setPanel(next);
        }}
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

describe('PdfHud — PageZoomChip page indicator and inline input', () => {
  it('renders X / Y indicator and turns into a prefilled selected input on click', () => {
    renderHud({ pageNumber: 14, numPages: 300 });

    const group = screen.getByRole('group', { name: PDF_LABELS.pageControls });
    const indicator = within(group).getByRole('button', {
      name: PDF_LABELS.pageIndicator(14, 300),
    });
    expect(indicator).toHaveTextContent('14 / 300');
    expect(indicator).toHaveClass(pageZoomStyles.pageButton!);

    fireEvent.click(indicator);

    const input = within(group).getByRole('textbox', { name: PDF_LABELS.pageInput });
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveValue('14');
    expect(input).toHaveFocus();
    expect((input as HTMLInputElement).selectionStart).toBe(0);
    expect((input as HTMLInputElement).selectionEnd).toBe(2);
    expect(within(group).getByText(PDF_LABELS.pageOf(300))).toBeInTheDocument();
  });

  it('jumps on Enter with a valid integer and returns focus to the indicator button', () => {
    const onPageJump = vi.fn();
    renderHud({ pageNumber: 14, numPages: 300, onPageJump });

    fireEvent.click(screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) }));
    const input = screen.getByRole('textbox', { name: PDF_LABELS.pageInput });

    fireEvent.change(input, { target: { value: '150' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onPageJump).toHaveBeenCalledTimes(1);
    expect(onPageJump).toHaveBeenCalledWith(150);
    expect(screen.queryByRole('textbox', { name: PDF_LABELS.pageInput })).toBeNull();
    expect(screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) })).toHaveFocus();
  });

  it('reverts without calling onPageJump on Enter with invalid values (0, 301, abc, 12.5)', () => {
    const onPageJump = vi.fn();
    renderHud({ pageNumber: 14, numPages: 300, onPageJump });

    for (const badValue of ['0', '301', 'abc', '12.5', '']) {
      fireEvent.click(screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) }));
      const input = screen.getByRole('textbox', { name: PDF_LABELS.pageInput });
      fireEvent.change(input, { target: { value: badValue } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(onPageJump).not.toHaveBeenCalled();
      const indicator = screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) });
      expect(indicator).toHaveTextContent('14 / 300');
      expect(indicator).toHaveFocus();
    }
  });

  it('reverts on Escape without bubbling to parent or window listeners and restores focus', () => {
    const onPageJump = vi.fn();
    const parentKeyDown = vi.fn();
    const windowKeyDown = vi.fn();
    window.addEventListener('keydown', windowKeyDown);

    try {
      render(
        <div onKeyDown={parentKeyDown}>
          <MemoryRouter>
            <PdfHud
              visible
              session={makeSession(1)}
              pageNumber={14}
              numPages={300}
              onPageJump={onPageJump}
              zoom={{ mode: 'fit-width' }}
              effectivePercent={100}
              onZoomIn={vi.fn()}
              onZoomOut={vi.fn()}
              onZoomReset={vi.fn()}
              outline={[]}
              currentOutlineItem={null}
              unresolvedOutline={new Set()}
              onOutlineSelect={vi.fn()}
              panel="none"
              onPanelChange={vi.fn()}
              isFullscreen={false}
              fullscreenSupported
              onToggleFullscreen={vi.fn()}
            />
          </MemoryRouter>
        </div>,
      );

      fireEvent.click(screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) }));
      const input = screen.getByRole('textbox', { name: PDF_LABELS.pageInput });
      fireEvent.change(input, { target: { value: '99' } });

      const escEvent = createEvent.keyDown(input, { key: 'Escape' });
      fireEvent(input, escEvent);

      expect(escEvent.defaultPrevented).toBe(true);
      expect(parentKeyDown).not.toHaveBeenCalled();
      expect(windowKeyDown).not.toHaveBeenCalled();
      expect(onPageJump).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) })).toHaveFocus();
    } finally {
      window.removeEventListener('keydown', windowKeyDown);
    }
  });

  it('reverts without calling onPageJump on blur', () => {
    const onPageJump = vi.fn();
    renderHud({ pageNumber: 14, numPages: 300, onPageJump });

    fireEvent.click(screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) }));
    const input = screen.getByRole('textbox', { name: PDF_LABELS.pageInput });
    fireEvent.change(input, { target: { value: '75' } });
    fireEvent.blur(input);

    expect(onPageJump).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: PDF_LABELS.pageInput })).toBeNull();
    expect(
      screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) }),
    ).toHaveTextContent('14 / 300');
  });
});

describe('PdfHud — PageZoomChip zoom controls', () => {
  it('renders fit-width and percent modes, calls zoom handlers, and disables at 50 / 300', () => {
    const onZoomIn = vi.fn();
    const onZoomOut = vi.fn();
    const onZoomReset = vi.fn();

    const { rerender, props } = renderHud({
      zoom: { mode: 'fit-width' },
      effectivePercent: 100,
      onZoomIn,
      onZoomOut,
      onZoomReset,
    });

    const zoomOutBtn = screen.getByRole('button', { name: PDF_LABELS.zoomOut });
    const zoomInBtn = screen.getByRole('button', { name: PDF_LABELS.zoomIn });
    const fitBtn = screen.getByRole('button', { name: PDF_LABELS.fitWidthFull });

    expect(zoomOutBtn).toBeEnabled();
    expect(zoomInBtn).toBeEnabled();
    expect(fitBtn).toHaveTextContent(PDF_LABELS.fitWidth);
    expect(fitBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomInBtn);
    fireEvent.click(fitBtn);
    expect(onZoomOut).toHaveBeenCalledTimes(1);
    expect(onZoomIn).toHaveBeenCalledTimes(1);
    expect(onZoomReset).toHaveBeenCalledTimes(1);

    // Percent mode at 50 %: zoom out disabled, label shows mono percent and resets on click
    rerender(
      <MemoryRouter>
        <PdfHud {...props} zoom={{ mode: 'percent', percent: 50 }} effectivePercent={50} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: PDF_LABELS.zoomOut })).toBeDisabled();
    expect(screen.getByRole('button', { name: PDF_LABELS.zoomIn })).toBeEnabled();
    const percent50Btn = screen.getByRole('button', { name: PDF_LABELS.zoomReset(50) });
    expect(percent50Btn).toHaveTextContent(PDF_LABELS.zoomPercent(50));
    expect(percent50Btn).toHaveAttribute('aria-pressed', 'false');
    expect(percent50Btn).toHaveClass(pageZoomStyles.zoomLabelPercent!);
    fireEvent.click(percent50Btn);
    expect(onZoomReset).toHaveBeenCalledTimes(2);

    // Percent mode at 300 %: zoom in disabled
    rerender(
      <MemoryRouter>
        <PdfHud {...props} zoom={{ mode: 'percent', percent: 300 }} effectivePercent={300} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: PDF_LABELS.zoomOut })).toBeEnabled();
    expect(screen.getByRole('button', { name: PDF_LABELS.zoomIn })).toBeDisabled();
    expect(screen.getByRole('button', { name: PDF_LABELS.zoomReset(300) })).toHaveTextContent(
      PDF_LABELS.zoomPercent(300),
    );
  });
});

describe('PdfHud — top chips and tool rail visibility rules', () => {
  it('renders title, FileNavigator and desktop tools without a settings button', () => {
    const onToggleFullscreen = vi.fn();
    const { rerender, props } = renderHud({
      session: makeSession(3),
      isFullscreen: false,
      fullscreenSupported: true,
      onToggleFullscreen,
    });

    expect(screen.getByText('Manual do Observatório')).toBeInTheDocument();
    expect(screen.getByText('Parte 1')).toBeInTheDocument();
    expect(screen.queryByText(/\.pdf/i)).toBeNull();

    const toolbar = screen.getByRole('toolbar', { name: READER_LABELS.tools });
    expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');

    const controls = Array.from(toolbar.querySelectorAll('a, button'));
    expect(controls.map((el) => el.getAttribute('aria-label'))).toEqual([
      READER_LABELS.back,
      EPUB_LABELS.toc,
      READER_LABELS.files,
      READER_LABELS.fullscreen,
      READER_LABELS.shortcuts,
    ]);
    expect(controls[0]).toHaveAttribute('href', workPath(props.session.work.id));
    expect(screen.queryByRole('button', { name: READER_LABELS.settings })).toBeNull();

    const fsButton = screen.getByRole('button', { name: READER_LABELS.fullscreen });
    expect(fsButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(fsButton);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <PdfHud {...props} isFullscreen />
      </MemoryRouter>,
    );
    const exitFsButton = screen.getByRole('button', { name: READER_LABELS.exitFullscreen });
    expect(exitFsButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides Sumário button and OutlineDrawer when outline is empty', () => {
    renderHud({ outline: [], panel: 'outline' });

    expect(screen.queryByRole('button', { name: EPUB_LABELS.toc })).toBeNull();
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).toBeNull();
  });

  it('hides FileNavigator, Arquivos button and FilesDrawer when the work has only 1 file', () => {
    renderHud({ session: makeSession(1), panel: 'files' });

    expect(screen.queryByRole('button', { name: READER_LABELS.previousFile })).toBeNull();
    expect(screen.queryByRole('button', { name: READER_LABELS.nextFile })).toBeNull();
    expect(screen.queryByRole('button', { name: READER_LABELS.files })).toBeNull();
    expect(screen.queryByRole('dialog', { name: READER_LABELS.files })).toBeNull();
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
      READER_LABELS.fullscreen,
    ]);
    expect(screen.queryByRole('button', { name: READER_LABELS.shortcuts })).toBeNull();
  });

  it('toggles panels, updates aria-pressed on Sumário, and restores focus on close', () => {
    const onPanelChangeSpy = vi.fn();
    render(<ControlledPdfHud session={makeSession(2)} onPanelChangeSpy={onPanelChangeSpy} />);

    const tocButton = screen.getByRole('button', { name: EPUB_LABELS.toc });
    expect(tocButton).toHaveAttribute('aria-pressed', 'false');
    tocButton.focus();

    fireEvent.click(tocButton);
    expect(onPanelChangeSpy).toHaveBeenLastCalledWith('outline');
    expect(tocButton).toHaveAttribute('aria-pressed', 'true');
    const outlineDialog = screen.getByRole('dialog', { name: EPUB_LABELS.toc });
    expect(outlineDialog.contains(document.activeElement)).toBe(true);

    fireEvent.click(tocButton);
    expect(onPanelChangeSpy).toHaveBeenLastCalledWith('none');
    expect(tocButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('dialog', { name: EPUB_LABELS.toc })).toBeNull();
    expect(tocButton).toHaveFocus();
  });
});

describe('PdfHud — OutlineDrawer and PdfShortcutsOverlay', () => {
  it('renders nested uls, marks current and disabled/unresolved entries, and calls onOutlineSelect without closing', () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;

    const onOutlineSelect = vi.fn();
    const onPanelChange = vi.fn();

    renderHud({
      panel: 'outline',
      outline: SAMPLE_OUTLINE,
      currentOutlineItem: OUTLINE_CH1,
      unresolvedOutline: new Set([OUTLINE_CH2_UNRESOLVED]),
      onOutlineSelect,
      onPanelChange,
    });

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.toc });
    expect(dialog).toHaveAttribute('data-placement', 'side');
    const nav = within(dialog).getByRole('navigation', { name: EPUB_LABELS.toc });
    const lists = nav.querySelectorAll('ul');
    expect(lists.length).toBe(3); // root + 2 nested sublists

    // Current item highlighted and scrolled into view
    const currentBtn = within(nav).getByRole('button', { name: OUTLINE_CH1.title });
    expect(currentBtn).toHaveAttribute('aria-current', 'true');
    expect(currentBtn).toBeEnabled();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });

    // Selecting an enabled entry calls onOutlineSelect and does NOT close the drawer itself
    const externalBtn = within(nav).getByRole('button', { name: OUTLINE_EXTERNAL.title });
    expect(externalBtn).toBeEnabled();
    fireEvent.click(externalBtn);
    expect(onOutlineSelect).toHaveBeenCalledWith(OUTLINE_EXTERNAL);
    expect(onPanelChange).not.toHaveBeenCalled();

    // Unresolved, empty-target, and unsafe-url entries are disabled with description
    for (const disabledItem of [OUTLINE_CH2_UNRESOLVED, OUTLINE_NO_TARGET, OUTLINE_UNSAFE_URL]) {
      const btn = within(nav).getByRole('button', { name: disabledItem.title });
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAttribute('title', PDF_LABELS.outlineUnavailable);
      fireEvent.click(btn);
    }
    expect(onOutlineSelect).toHaveBeenCalledTimes(1);
  });

  it('uses bottom sheet placement on mobile for OutlineDrawer and FilesDrawer', () => {
    mockViewport(false);
    const { rerender, props } = renderHud({ panel: 'outline' });
    expect(screen.getByRole('dialog', { name: EPUB_LABELS.toc })).toHaveAttribute(
      'data-placement',
      'bottom',
    );

    rerender(
      <MemoryRouter>
        <PdfHud {...props} panel="files" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('dialog', { name: READER_LABELS.files })).toHaveAttribute(
      'data-placement',
      'bottom',
    );
  });

  it('renders every PDF shortcut in PdfShortcutsOverlay and closes via close button', () => {
    const onPanelChange = vi.fn();
    renderHud({ panel: 'shortcuts', onPanelChange });

    const dialog = screen.getByRole('dialog', { name: READER_LABELS.shortcuts });
    const list = dialog.querySelector('dl');
    expect(list).not.toBeNull();

    for (const shortcut of PDF_SHORTCUTS) {
      const keyEl = within(list!).getByText(shortcut.keys);
      expect(keyEl.tagName).toBe('KBD');
      expect(within(list!).getByText(shortcut.description)).toBeInTheDocument();
    }

    fireEvent.click(within(dialog).getByRole('button', { name: READER_LABELS.close }));
    expect(onPanelChange).toHaveBeenCalledWith('none');
  });
});

describe('PdfHud — hidden state and click propagation', () => {
  it('hides chips from the accessibility tree when visible=false while keeping open panels interactive', () => {
    const onPanelChange = vi.fn();
    renderHud({ visible: false, panel: 'shortcuts', onPanelChange });

    const chips = screen.getByTestId('pdf-hud-chips');
    expect(chips).toHaveAttribute('inert');
    expect(chips).toHaveAttribute('aria-hidden', 'true');
    // Hidden chips are excluded from accessible queries
    expect(screen.queryByRole('toolbar', { name: READER_LABELS.tools })).toBeNull();
    expect(screen.queryByRole('group', { name: PDF_LABELS.pageControls })).toBeNull();

    // Open panel stays outside the hidden chips layer and interactive
    const dialog = screen.getByRole('dialog', { name: READER_LABELS.shortcuts });
    expect(chips.contains(dialog)).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: READER_LABELS.close }));
    expect(onPanelChange).toHaveBeenCalledWith('none');
  });

  it('blurs focus inside the chips when the HUD hides', () => {
    const { rerender, props } = renderHud({ visible: true });

    const pageBtn = screen.getByRole('button', { name: PDF_LABELS.pageIndicator(14, 300) });
    pageBtn.focus();
    expect(pageBtn).toHaveFocus();

    rerender(
      <MemoryRouter>
        <PdfHud {...props} visible={false} />
      </MemoryRouter>,
    );

    expect(pageBtn).not.toHaveFocus();
    expect(screen.getByTestId('pdf-hud-chips').contains(document.activeElement)).toBe(false);
  });

  it('stops click propagation from every chip and panel so the reader does not toggle the HUD', () => {
    const parentClick = vi.fn();
    const session = makeSession(2);

    const { rerender } = render(
      <div onClick={parentClick}>
        <MemoryRouter>
          <PdfHud
            visible
            session={session}
            pageNumber={14}
            numPages={300}
            onPageJump={vi.fn()}
            zoom={{ mode: 'fit-width' }}
            effectivePercent={100}
            onZoomIn={vi.fn()}
            onZoomOut={vi.fn()}
            onZoomReset={vi.fn()}
            outline={SAMPLE_OUTLINE}
            currentOutlineItem={OUTLINE_CH1}
            unresolvedOutline={new Set()}
            onOutlineSelect={vi.fn()}
            panel="outline"
            onPanelChange={vi.fn()}
            isFullscreen={false}
            fullscreenSupported
            onToggleFullscreen={vi.fn()}
          />
        </MemoryRouter>
      </div>,
    );

    fireEvent.click(screen.getByText('Manual do Observatório'));
    fireEvent.click(screen.getByText('Parte 1'));
    fireEvent.click(screen.getByRole('toolbar', { name: READER_LABELS.tools }));
    fireEvent.click(screen.getByRole('group', { name: PDF_LABELS.pageControls }));
    fireEvent.click(screen.getByRole('dialog', { name: EPUB_LABELS.toc }));

    rerender(
      <div onClick={parentClick}>
        <MemoryRouter>
          <PdfHud
            visible
            session={session}
            pageNumber={14}
            numPages={300}
            onPageJump={vi.fn()}
            zoom={{ mode: 'fit-width' }}
            effectivePercent={100}
            onZoomIn={vi.fn()}
            onZoomOut={vi.fn()}
            onZoomReset={vi.fn()}
            outline={SAMPLE_OUTLINE}
            currentOutlineItem={OUTLINE_CH1}
            unresolvedOutline={new Set()}
            onOutlineSelect={vi.fn()}
            panel="shortcuts"
            onPanelChange={vi.fn()}
            isFullscreen={false}
            fullscreenSupported
            onToggleFullscreen={vi.fn()}
          />
        </MemoryRouter>
      </div>,
    );
    fireEvent.click(screen.getByRole('dialog', { name: READER_LABELS.shortcuts }));

    expect(parentClick).not.toHaveBeenCalled();
  });
});
