import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkFile } from '@estante/shared';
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
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

function makeFile(overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: '01950000-0000-7000-8000-000000000010',
    workId: '01950000-0000-7000-8000-000000000001',
    fileName: 'cap-01.cbz',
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
    importedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

describe('TechnicalDetailsDialog', () => {
  it('renders key/value rows with the file name, formats, size and pages', () => {
    const onClose = vi.fn();
    render(<TechnicalDetailsDialog file={makeFile()} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'Detalhes técnicos' });
    expect(within(dialog).getByText('Nome do arquivo')).toBeInTheDocument();
    expect(within(dialog).getByText('cap-01.cbz')).toBeInTheDocument();
    expect(within(dialog).getByText('Formato')).toBeInTheDocument();
    expect(within(dialog).getByText('CBZ')).toBeInTheDocument();
    expect(within(dialog).getByText('Formato original')).toBeInTheDocument();
    expect(within(dialog).getByText('CBR')).toBeInTheDocument();
    expect(within(dialog).getByText('Tamanho')).toBeInTheDocument();
    expect(within(dialog).getByText('812 KB')).toBeInTheDocument();
    expect(within(dialog).getByText('Páginas')).toBeInTheDocument();
    expect(within(dialog).getByText('32')).toBeInTheDocument();

    const footerClose = within(dialog).getByText('Fechar');
    fireEvent.click(footerClose);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('omits Páginas when pageCount is null and renders nothing when file is null', () => {
    const { container, rerender } = render(
      <TechnicalDetailsDialog
        file={makeFile({
          fileName: 'texto.epub',
          format: 'epub',
          originalFormat: 'cbr',
          pageCount: null,
          sizeBytes: 12 * 1024 * 1024,
        })}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('texto.epub')).toBeInTheDocument();
    expect(screen.getByText('EPUB')).toBeInTheDocument();
    expect(screen.getByText('CBR')).toBeInTheDocument();
    expect(screen.getByText('12 MB')).toBeInTheDocument();
    expect(screen.queryByText('Páginas')).not.toBeInTheDocument();

    rerender(<TechnicalDetailsDialog file={null} onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
