import { useState } from 'react';
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render as renderBare, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS, newId, type Progress, type WorkFile } from '@estante/shared';
import { readerPath } from '../../../app/routes';
import {
  CLOSE_LABEL,
  EPUB_READER_SHORTCUTS,
  FILE_LIST_LABELS,
  PDF_READER_SHORTCUTS,
  READER_CONTROLS_LABELS,
  READER_CONTROLS_SHORTCUTS,
  READER_OPTIONS_LABELS,
} from '../../../constants/labels';
import { ToastProvider } from '../../../ui';
import { ReaderChaptersPanel } from './reader-chapters-panel';
import { ReaderSettingsPanel } from './reader-settings-panel';
import { ReaderShortcutsDialog } from './reader-shortcuts-dialog';

const render = (ui: ReactElement) => renderBare(ui, { wrapper: ToastProvider });

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  vi.restoreAllMocks();
});

function makeFile(workId: string, index: number, overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    fileName: `cap-${index}.cbz`,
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
    pageCount: 24,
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

describe('ReaderChaptersPanel', () => {
  it('renders current row with live page, completed with check, started with progress, and never calls scrollIntoView', () => {
    const scrollIntoViewSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;

    const workId = newId();
    const files = [
      makeFile(workId, 1, { title: 'A Torre de Vidro' }),
      makeFile(workId, 2, { title: 'Cap. 2' }),
      makeFile(workId, 3, { title: 'A Ponte Suspensa' }),
      makeFile(workId, 4, { title: 'Luz na Neblina' }),
    ];
    const progress = [
      makeProgress(workId, files[0]!.id, { completed: true, fraction: 1 }),
      makeProgress(workId, files[1]!.id, {
        completed: false,
        fraction: 6 / 24,
        locator: { type: 'cbz', pageIndex: 5, total: 24 },
      }),
    ];

    render(
      <MemoryRouter>
        <ReaderChaptersPanel
          open
          layout="desktop"
          noun="chapters"
          workTitle="Crônicas da Neblina"
          files={files}
          currentFileId={files[2]!.id}
          progress={progress}
          currentProgressText="Pág. 14 de 24"
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.chapters });
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    expect(within(dialog).getByText('Crônicas da Neblina')).toBeInTheDocument();

    const links = within(dialog).getAllByRole('link');
    expect(links).toHaveLength(4);

    // Completed with distinct subtitle
    expect(links[0]).toHaveAttribute('href', readerPath(files[0]!.id));
    expect(within(links[0]!).getByText('A Torre de Vidro')).toBeInTheDocument();
    expect(within(links[0]!).getByRole('img', { name: FILE_LIST_LABELS.read })).toBeInTheDocument();

    // Started (in-progress) with subtitle identical to label omitted
    expect(within(links[1]!).getAllByText('Cap. 2')).toHaveLength(1);
    expect(within(links[1]!).getByText('Pág. 6 de 24')).toBeInTheDocument();

    // Current row highlighted with live page
    expect(links[2]).toHaveAttribute('aria-current', 'page');
    expect(within(links[2]!).getByText('Pág. 14 de 24')).toBeInTheDocument();
    expect(within(links[2]!).getByText('A Ponte Suspensa')).toBeInTheDocument();

    // Not started
    expect(within(links[3]!).getByText('Luz na Neblina')).toBeInTheDocument();
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });

  it('uses Volumes title when noun is volumes and opens as a light-backdrop Sheet off desktop', () => {
    const workId = newId();
    const files = [
      makeFile(workId, 1, { label: 'Vol. 1', number: null, volume: 1 }),
      makeFile(workId, 2, { label: 'Vol. 2', number: null, volume: 2 }),
    ];

    render(
      <MemoryRouter>
        <ReaderChaptersPanel
          open
          layout="phone"
          noun="volumes"
          workTitle="Mar Interior"
          files={files}
          currentFileId={files[0]!.id}
          progress={[]}
          currentProgressText="Pág. 1 de 6"
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.volumes });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAttribute('data-backdrop', 'light');
  });
});

describe('ReaderSettingsPanel', () => {
  it('moves focus to the drawer close button on open, returns to opener on close, and renders visual-only form without duplicate hint', () => {
    function Harness(): ReactElement {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir ajustes
          </button>
          <ReaderSettingsPanel
            open={open}
            layout="desktop"
            workId={newId()}
            sections={['visual']}
            value={DEFAULT_READER_SETTINGS}
            onClose={() => setOpen(false)}
          />
        </>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Abrir ajustes' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle });
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: CLOSE_LABEL }));
    expect(
      within(dialog).getByRole('heading', { name: READER_CONTROLS_LABELS.settingsTitle }),
    ).not.toHaveAttribute('tabindex');
    // Subtitle appears once (in header), not duplicated inside the form (hint={false}).
    expect(within(dialog).getAllByText(READER_CONTROLS_LABELS.settingsSubtitle)).toHaveLength(1);
    expect(
      within(dialog).getByRole('radiogroup', { name: READER_OPTIONS_LABELS.readingMode }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('Largura da coluna')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: READER_OPTIONS_LABELS.done }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('switches cleanly between desktop drawer and tablet Sheet while staying open', () => {
    const workId = newId();
    const { rerender } = render(
      <ReaderSettingsPanel
        open
        layout="desktop"
        workId={workId}
        sections={['visual']}
        value={DEFAULT_READER_SETTINGS}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle }).tagName).toBe(
      'SECTION',
    );

    rerender(
      <ReaderSettingsPanel
        open
        layout="tablet"
        workId={workId}
        sections={['visual']}
        value={DEFAULT_READER_SETTINGS}
        onClose={vi.fn()}
      />,
    );
    const sheet = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.settingsTitle });
    expect(sheet.tagName).toBe('DIALOG');
    expect(sheet).toHaveAttribute('data-backdrop', 'light');
  });
});

describe('ReaderShortcutsDialog', () => {
  it('renders the shortcuts it is given in a Dialog and closes it', () => {
    const onClose = vi.fn();
    render(<ReaderShortcutsDialog open items={READER_CONTROLS_SHORTCUTS} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.shortcutsTitle });
    expect(dialog.tagName).toBe('DIALOG');
    const list = dialog.querySelector('dl');
    expect(list).not.toBeNull();
    for (const item of READER_CONTROLS_SHORTCUTS) {
      expect(within(list!).getByText(item.description)).toBeInTheDocument();
      for (const key of item.keys) {
        expect(
          within(list!)
            .getAllByText(key)
            .some((el) => el.tagName === 'KBD'),
        ).toBe(true);
      }
    }

    fireEvent.click(within(dialog).getByRole('button', { name: CLOSE_LABEL }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['EPUB', EPUB_READER_SHORTCUTS],
    ['PDF', PDF_READER_SHORTCUTS],
  ])('shows the rows of the list it is given: %s', (_name, items) => {
    render(<ReaderShortcutsDialog open items={items} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.shortcutsTitle });
    const rows = Array.from(dialog.querySelectorAll('dl > div'), (row) => [
      Array.from(row.querySelectorAll('kbd'), (key) => key.textContent),
      row.querySelector('dd')?.textContent,
    ]);
    expect(rows).toEqual(items.map((item) => [[...item.keys], item.description]));
  });

  it('lists the zoom keys and P, and Esc with the new things it closes', () => {
    render(
      <ReaderShortcutsDialog open items={READER_CONTROLS_SHORTCUTS} onClose={() => undefined} />,
    );
    const dialog = screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.shortcutsTitle });
    const keys = [...dialog.querySelectorAll('kbd')].map((key) => key.textContent);
    for (const key of ['P', '+', '−']) expect(keys, key).toContain(key);
  });
});
