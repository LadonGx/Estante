import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkFile } from '@estante/shared';
import { SHEET_QUERY } from '../../app/use-media-query';
import { TechnicalDetailsDialog } from './technical-details-dialog';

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
  vi.unstubAllGlobals();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

function makeFile(overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: '01950000-0000-7000-8000-000000000010',
    workId: '01950000-0000-7000-8000-000000000001',
    fileName: 'cap-01.cbr',
    format: 'cbz',
    originalFormat: 'cbr',
    sizeBytes: 812 * 1024,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey: 'files/cap-01.cbz',
    coverKey: null,
    label: 'Cap. 1',
    title: null,
    number: 1,
    volume: null,
    sortIndex: 1,
    pageCount: 32,
    importedAt: '2026-12-16T12:00:00.000Z',
    createdAt: '2026-12-16T12:00:00.000Z',
    updatedAt: '2026-12-16T12:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

function makeChapter(number: number, overrides: Partial<WorkFile> = {}): WorkFile {
  return makeFile({
    id: `01950000-0000-7000-8000-00000000002${number}`,
    fileName: `cap-0${number}.cbz`,
    originalFormat: 'cbz',
    label: `Cap. ${number}`,
    number,
    sortIndex: number,
    ...overrides,
  });
}

/** The rows of the list, as `[label, value]` pairs in the order shown. */
function shownRows(): [string, string][] {
  const terms = [...document.querySelectorAll('dt')];
  return terms.map((term) => [term.textContent ?? '', term.nextElementSibling?.textContent ?? '']);
}

describe('TechnicalDetailsDialog', () => {
  it('shows one file without pills, with the rows in order', () => {
    const onClose = vi.fn();
    render(<TechnicalDetailsDialog files={[makeFile()]} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(shownRows()).toEqual([
      ['Formato', 'CBZ'],
      ['Importado como', 'CBR, convertido para CBZ'],
      ['Nome do arquivo', 'cap-01.cbr'],
      ['Páginas', '32'],
      ['Tamanho', '812 KB'],
      ['Importado em', '16/12/2026'],
    ]);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('omits Páginas when unknown and shows the format once when nothing was converted', () => {
    const file = makeFile({
      fileName: 'texto.epub',
      format: 'epub',
      originalFormat: 'epub',
      pageCount: null,
      sizeBytes: 12 * 1024 * 1024,
    });
    render(<TechnicalDetailsDialog files={[file]} onClose={vi.fn()} />);

    expect(shownRows().slice(0, 4)).toEqual([
      ['Formato', 'EPUB'],
      ['Importado como', 'EPUB'],
      ['Nome do arquivo', 'texto.epub'],
      ['Tamanho', '12 MB'],
    ]);
    expect(screen.queryByText('Páginas')).not.toBeInTheDocument();
  });

  it('renders nothing without files', () => {
    const { container } = render(<TechnicalDetailsDialog files={[]} onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a pill per file in reading order, starting on the given one', () => {
    const files = [makeChapter(3), makeChapter(1), makeChapter(2)];
    render(<TechnicalDetailsDialog files={files} initialFileId={files[2]!.id} onClose={vi.fn()} />);

    const tabs = screen.getByRole('tablist', { name: 'Arquivos da obra' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Cap. 1', 'Cap. 2', 'Cap. 3']);
    expect(screen.getByRole('tab', { name: 'Cap. 2' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Cap. 2' })).toHaveTextContent('cap-02.cbz');

    fireEvent.click(screen.getByRole('tab', { name: 'Cap. 3' }));
    expect(screen.getByRole('tabpanel', { name: 'Cap. 3' })).toHaveTextContent('cap-03.cbz');
  });

  it('falls back to the first file when the selected one disappears', () => {
    const files = [makeChapter(1), makeChapter(2), makeChapter(3)];
    const { rerender } = render(
      <TechnicalDetailsDialog files={files} initialFileId={files[2]!.id} onClose={vi.fn()} />,
    );

    rerender(
      <TechnicalDetailsDialog
        files={files.slice(0, 2)}
        initialFileId={files[2]!.id}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Cap. 1' })).toHaveAttribute('aria-selected', 'true');
  });

  it('starts again on the given file when opened again', () => {
    const files = [makeChapter(1), makeChapter(2)];
    const props = { initialFileId: files[1]!.id, onClose: vi.fn() };
    const { rerender } = render(<TechnicalDetailsDialog files={files} {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Cap. 1' }));

    rerender(<TechnicalDetailsDialog files={[]} {...props} />);
    rerender(<TechnicalDetailsDialog files={files} {...props} />);

    expect(screen.getByRole('tab', { name: 'Cap. 2' })).toHaveAttribute('aria-selected', 'true');
  });

  it('stays a dialog when the keyboard makes the window short', () => {
    let short = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return short && query === SHEET_QUERY;
      },
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));
    render(<TechnicalDetailsDialog files={[makeFile()]} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Detalhes do arquivo' });

    short = true;
    act(() => listeners.forEach((listener) => listener()));

    expect(screen.getByRole('dialog', { name: 'Detalhes do arquivo' })).toBe(dialog);
  });

  it('opens as a sheet where the design asks for one', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === SHEET_QUERY,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const onClose = vi.fn();
    render(<TechnicalDetailsDialog files={[makeFile()]} onClose={onClose} />);

    const sheet = screen.getByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(sheet.className).toMatch(/sheet/);
    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
