import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toSortTitle, type Progress, type WorkFile } from '@estante/shared';
import { DESKTOP_QUERY } from '../../app/use-media-query';
import { mockViewport } from '../../app/test-utils';
import { resetDbForTests } from '../../data/db';
import { workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { ToastProvider } from '../../ui';
import { FileList, getFileListHeading, type FileListProps } from './file-list';

const WORK_ID = '01950000-0000-7000-8000-000000000001';
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  mockViewport(true);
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
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

let fileCounter = 0;

function makeFile(overrides: Partial<WorkFile> = {}): WorkFile {
  fileCounter += 1;
  const id = overrides.id ?? `file-${fileCounter}`;
  return {
    id,
    workId: WORK_ID,
    fileName: `hidden-${fileCounter}.cbz`,
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey: `files/hidden-${fileCounter}.cbz`,
    coverKey: null,
    label: `Cap. ${fileCounter}`,
    title: null,
    number: null,
    volume: null,
    sortIndex: fileCounter,
    pageCount: 32,
    importedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

function makeProgress(workFileId: string, overrides: Partial<Progress> = {}): Progress {
  return {
    id: `progress-${workFileId}`,
    workId: WORK_ID,
    workFileId,
    locator: null,
    fraction: 0,
    completed: false,
    lastReadAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

function createProps(overrides: Partial<FileListProps> = {}): FileListProps {
  return {
    files: [],
    progress: [],
    currentWorkId: WORK_ID,
    busy: false,
    onMarkRead: vi.fn(async () => {}),
    onMarkUnread: vi.fn(async () => {}),
    onMove: vi.fn(async () => {}),
    onSplit: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    ...overrides,
  };
}

function renderFileList(props: FileListProps): ReturnType<typeof render> {
  const router = createMemoryRouter(
    [
      { path: '/', element: <FileList {...props} /> },
      { path: '/ler/:workFileId', element: <div>Leitor</div> },
    ],
    { initialEntries: ['/'] },
  );
  return render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
}

function getRows(): HTMLElement[] {
  return screen.getAllByRole('listitem');
}

function getRow(label: string): HTMLElement {
  const row = getRows().find((item) => within(item).queryByText(label, { exact: true }) !== null);
  if (!row) throw new Error(`Row not found: ${label}`);
  return row;
}

function openRowMenu(row: HTMLElement): HTMLElement {
  fireEvent.click(within(row).getByRole('button', { name: /^Mais opções de / }));
  return screen.getByRole('menu');
}

function clickRowMenuItem(row: HTMLElement, name: string): void {
  // The list is in a portal, outside the row; only one menu is open at a time.
  openRowMenu(row);
  fireEvent.click(screen.getByRole('menuitem', { name }));
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 3; i += 1) {
      await Promise.resolve();
    }
  });
}

function enterSelectionMode(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Selecionar' }));
  expect(screen.getByTestId('selection-bar')).toBeInTheDocument();
}

function selectionBar(): HTMLElement {
  return screen.getByTestId('selection-bar');
}

function barButton(name: string): HTMLElement {
  return within(selectionBar()).getByRole('button', { name });
}

function selectFiles(labels: string[]): void {
  for (const label of labels) {
    fireEvent.click(screen.getByRole('checkbox', { name: `Selecionar ${label}` }));
  }
}

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('getFileListHeading', () => {
  it('uses strict majority rules and prefers chapters over volumes', () => {
    const numbered = (id: string): WorkFile => makeFile({ id, number: 1 });
    const volumeOnly = (id: string): WorkFile => makeFile({ id, volume: 2 });
    const plain = (id: string): WorkFile => makeFile({ id });

    expect(getFileListHeading([])).toBe('Arquivos');
    expect(getFileListHeading([numbered('a')])).toBe('Capítulos');
    expect(getFileListHeading([volumeOnly('a'), volumeOnly('b')])).toBe('Volumes');
    expect(getFileListHeading([numbered('a'), plain('b')])).toBe('Arquivos');
    expect(getFileListHeading([numbered('a'), numbered('b'), plain('c')])).toBe('Capítulos');
    expect(getFileListHeading([volumeOnly('a'), volumeOnly('b'), numbered('c')])).toBe('Volumes');
    expect(
      getFileListHeading([
        makeFile({ id: 'a', number: 1, volume: 1 }),
        makeFile({ id: 'b', number: 2, volume: 1 }),
        plain('c'),
      ]),
    ).toBe('Capítulos');
  });

  it('renders the heading derived from the files', () => {
    renderFileList(
      createProps({
        files: [
          makeFile({ id: 'f1', label: 'Cap. 1', number: 1 }),
          makeFile({ id: 'f2', label: 'Cap. 2', number: 2 }),
        ],
      }),
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Capítulos' })).toBeInTheDocument();
  });
});

describe('FileList rows', () => {
  it('renders completed, in-progress and not-started states with text and accessible names', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Doc', format: 'pdf' }),
      makeFile({ id: 'f3', label: 'Livro', format: 'epub' }),
      makeFile({ id: 'f4', label: 'Cap. 4' }),
      makeFile({ id: 'f5', label: 'Sem progresso' }),
    ];
    const progress = [
      makeProgress('f1', { completed: true, fraction: 1 }),
      makeProgress('f2', {
        locator: { type: 'pdf', pageNumber: 5, total: 10 },
        fraction: 0.5,
      }),
      makeProgress('f3', {
        locator: { type: 'epub', cfi: 'epubcfi(/6/4)', fraction: 0.43 },
        fraction: 0.43,
      }),
      makeProgress('f4', {
        locator: { type: 'cbz', pageIndex: 13, total: 32 },
        fraction: 0.44,
      }),
    ];

    renderFileList(createProps({ files, progress }));

    const completedRow = getRow('Cap. 1');
    expect(within(completedRow).getByRole('img', { name: 'Lido' })).toBeInTheDocument();
    expect(screen.queryByText('Lido')).not.toBeInTheDocument();
    expect(within(completedRow).getByRole('link')).toHaveAttribute('href', '/ler/f1');

    const pdfRow = getRow('Doc');
    expect(within(pdfRow).getByText('Pág. 5 de 10')).toBeInTheDocument();
    expect(within(pdfRow).getByRole('progressbar', { name: 'Progresso de Doc' })).toHaveAttribute(
      'aria-valuenow',
      '50',
    );

    const epubRow = getRow('Livro');
    expect(within(epubRow).getByText('43%')).toBeInTheDocument();
    expect(
      within(epubRow).getByRole('progressbar', { name: 'Progresso de Livro' }),
    ).toHaveAttribute('aria-valuenow', '43');

    const cbzRow = getRow('Cap. 4');
    expect(within(cbzRow).getByText('Pág. 14 de 32')).toBeInTheDocument();
    expect(
      within(cbzRow).getByRole('progressbar', { name: 'Progresso de Cap. 4' }),
    ).toHaveAttribute('aria-valuenow', '44');

    const unreadRow = getRow('Sem progresso');
    expect(within(unreadRow).getByText('Não lido')).toBeInTheDocument();
    expect(within(unreadRow).queryByRole('img', { name: 'Não lido' })).not.toBeInTheDocument();
    expect(within(unreadRow).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(completedRow.className).not.toBe(unreadRow.className);

    expect(screen.queryByText(/\.(cbz|pdf|epub)/i)).not.toBeInTheDocument();
    expect(screen.queryByText('hidden-1.cbz')).not.toBeInTheDocument();
  });

  it('renders metadata title as a second line only when present and different from the label', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1', title: '  A Origem  ' }),
      makeFile({ id: 'f2', label: 'Cap. 2', title: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3', title: '   ' }),
      makeFile({ id: 'f4', label: 'Cap. 4', title: null }),
    ];

    renderFileList(createProps({ files }));

    expect(within(getRow('Cap. 1')).getByText('A Origem')).toBeInTheDocument();
    expect(within(getRow('Cap. 1')).getByRole('link')).toHaveTextContent('Cap. 1A OrigemNão lido');
    expect(within(getRow('Cap. 2')).getAllByText('Cap. 2')).toHaveLength(1);
    expect(getRow('Cap. 2')).toHaveTextContent(/^Cap\. 2Não lido$/);
    expect(getRow('Cap. 3')).toHaveTextContent(/^Cap\. 3Não lido$/);
    expect(getRow('Cap. 4')).toHaveTextContent(/^Cap\. 4Não lido$/);
  });

  it('links rows to the reader route', () => {
    renderFileList(createProps({ files: [makeFile({ id: 'f1', label: 'Cap. 1' })] }));

    const link = within(getRow('Cap. 1')).getByRole('link');
    expect(link).toHaveAttribute('href', '/ler/f1');
    fireEvent.click(link);
    expect(screen.getByText('Leitor')).toBeInTheDocument();
  });

  it('never shows file names or extensions in the list; technical details is the only place', () => {
    const file = makeFile({
      id: 'f1',
      label: 'Cap. 1',
      fileName: 'segredo-oculto.cbz',
      format: 'cbz',
      originalFormat: 'cbr',
      sizeBytes: 812 * 1024,
      pageCount: 32,
    });

    renderFileList(createProps({ files: [file] }));

    expect(screen.queryByText('segredo-oculto.cbz')).not.toBeInTheDocument();
    expect(screen.queryByText(/\.(cbz|cbr)/i)).not.toBeInTheDocument();

    const row = getRow('Cap. 1');
    const menu = openRowMenu(row);
    expect(within(menu).queryByText(/\.(cbz|cbr)/i)).not.toBeInTheDocument();
    expect(within(menu).queryByText('segredo-oculto.cbz')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Detalhes do arquivo' }));
    const dialog = screen.getByRole('dialog', { name: 'Detalhes do arquivo' });
    expect(within(dialog).getByText('segredo-oculto.cbz')).toBeInTheDocument();
    expect(within(dialog).getByText('CBZ')).toBeInTheDocument();
    expect(within(dialog).getByText('CBR, convertido para CBZ')).toBeInTheDocument();
    expect(within(dialog).getByText('812 KB')).toBeInTheDocument();
    expect(within(dialog).getByText('32')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog', { name: 'Detalhes do arquivo' })).not.toBeInTheDocument();
    expect(screen.queryByText(/\.(cbz|cbr)/i)).not.toBeInTheDocument();
  });

  it('gives every row menu a distinct accessible name with its file label', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files }));

    const firstRow = getRow('Cap. 1');
    const secondRow = getRow('Cap. 2');
    const firstTrigger = within(firstRow).getByRole('button', { name: 'Mais opções de Cap. 1' });
    const secondTrigger = within(secondRow).getByRole('button', { name: 'Mais opções de Cap. 2' });
    expect(firstTrigger).not.toBe(secondTrigger);
    expect(screen.queryByRole('button', { name: 'Mais opções' })).not.toBeInTheDocument();

    fireEvent.click(firstTrigger);
    const menu = screen.getByRole('menu');
    expect(menu).toHaveAccessibleName('Mais opções de Cap. 1');
    expect(within(menu).getByRole('menuitem', { name: 'Detalhes do arquivo' })).toBeInTheDocument();
    expect(secondTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByRole('menu')).toHaveLength(1);
  });

  it('keeps the row menu trigger as a sibling of the link and lists actions in order', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files }));

    const row = getRow('Cap. 1');
    const link = within(row).getByRole('link');
    const trigger = within(row).getByRole('button', { name: 'Mais opções de Cap. 1' });
    expect(link.contains(trigger)).toBe(false);
    expect(trigger.closest('a')).toBeNull();
    expect(trigger.closest('li')).toBe(row);

    const menu = openRowMenu(row);
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Marcar como lido',
      'Detalhes do arquivo',
      'Mover para obra…',
      'Separar',
      'Excluir arquivo',
    ]);
  });

  it('hides Separar from the row menu when the work has only one file', () => {
    renderFileList(createProps({ files: [makeFile({ id: 'f1', label: 'Cap. 1' })] }));

    const row = getRow('Cap. 1');
    const menu = openRowMenu(row);
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Marcar como lido', 'Detalhes do arquivo', 'Mover para obra…', 'Excluir arquivo']);
    expect(within(menu).queryByRole('menuitem', { name: 'Separar' })).not.toBeInTheDocument();
  });

  it('toggles the read label by row state and calls the matching callback', async () => {
    const onMarkRead = vi.fn(async () => {});
    const onMarkUnread = vi.fn(async () => {});
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];
    const progress = [makeProgress('f2', { completed: true, fraction: 1 })];

    renderFileList(createProps({ files, progress, onMarkRead, onMarkUnread }));

    clickRowMenuItem(getRow('Cap. 1'), 'Marcar como lido');
    expect(onMarkRead).toHaveBeenCalledTimes(1);
    expect(onMarkRead).toHaveBeenCalledWith(['f1']);
    expect(onMarkUnread).not.toHaveBeenCalled();
    await flushPromises();

    const menu = openRowMenu(getRow('Cap. 2'));
    expect(
      within(menu).getByRole('menuitem', { name: 'Marcar como não lido' }),
    ).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Marcar como não lido' }));
    expect(onMarkUnread).toHaveBeenCalledTimes(1);
    expect(onMarkUnread).toHaveBeenCalledWith(['f2']);
    expect(onMarkRead).toHaveBeenCalledTimes(1);
    await flushPromises();
  });

  it('calls onSplit for a single file when the work has 2+ files', async () => {
    const onSplit = vi.fn(async () => {});
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files, onSplit }));

    clickRowMenuItem(getRow('Cap. 1'), 'Separar');
    expect(onSplit).toHaveBeenCalledTimes(1);
    expect(onSplit).toHaveBeenCalledWith(['f1']);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await flushPromises();
  });

  it('confirms single-file deletion with the label and calls onDelete with the file id', async () => {
    const onDelete = vi.fn(async () => {});
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files, onDelete }));

    clickRowMenuItem(getRow('Cap. 1'), 'Excluir arquivo');
    const dialog = screen.getByRole('dialog', { name: 'Excluir arquivo' });
    expect(
      within(dialog).getByText('Excluir “Cap. 1”? O arquivo será apagado deste aparelho.'),
    ).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(['f1']);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Excluir arquivo' })).not.toBeInTheDocument(),
    );
  });

  it('opens the move dialog for a single file and calls onMove with the target work', async () => {
    await resetDbForTests();
    const target = await workRepo.create(
      workInput({ title: 'Outra Obra', sortTitle: toSortTitle('Outra Obra'), kind: 'book' }),
    );
    const onMove = vi.fn(async () => {});
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files, onMove }));

    clickRowMenuItem(getRow('Cap. 1'), 'Mover para obra…');
    const dialog = screen.getByRole('dialog', { name: 'Mover para obra' });
    const radio = await within(dialog).findByRole('radio', { name: /Outra Obra/ });
    fireEvent.click(radio);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mover' }));

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(['f1'], expect.objectContaining({ id: target.id }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Mover para obra' })).not.toBeInTheDocument(),
    );
  });

  it('disables Selecionar and ignores mutating row menu actions while busy', async () => {
    const onMarkRead = vi.fn(async () => {});
    const onMove = vi.fn(async () => {});
    const onSplit = vi.fn(async () => {});
    const onDelete = vi.fn(async () => {});
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files, busy: true, onMarkRead, onMove, onSplit, onDelete }));

    expect(screen.getByRole('button', { name: 'Selecionar' })).toBeDisabled();

    clickRowMenuItem(getRow('Cap. 1'), 'Marcar como lido');
    await flushPromises();
    clickRowMenuItem(getRow('Cap. 1'), 'Excluir arquivo');
    await flushPromises();
    clickRowMenuItem(getRow('Cap. 1'), 'Mover para obra…');
    await flushPromises();
    clickRowMenuItem(getRow('Cap. 1'), 'Separar');
    await flushPromises();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onMarkRead).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    expect(onSplit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('FileList filter and sort', () => {
  it('filters Não lidos, shows the all-read message and keeps the segmented state', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const progress = [makeProgress('f3', { completed: true, fraction: 1 })];

    renderFileList(createProps({ files, progress }));
    expect(getRows()).toHaveLength(3);

    const filter = screen.getByRole('radiogroup', { name: 'Filtrar arquivos' });
    const allOption = within(filter).getByRole('radio', { name: 'Todos' });
    const unreadOption = within(filter).getByRole('radio', { name: 'Não lidos' });
    expect(allOption).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(unreadOption);
    expect(unreadOption).toHaveAttribute('aria-checked', 'true');
    expect(getRows()).toHaveLength(2);
    expect(within(getRow('Cap. 1')).getByText('Cap. 1')).toBeInTheDocument();
    expect(within(getRow('Cap. 2')).getByText('Cap. 2')).toBeInTheDocument();
    expect(screen.queryByText('Cap. 3')).not.toBeInTheDocument();

    fireEvent.click(allOption);
    expect(getRows()).toHaveLength(3);

    cleanup();
    renderFileList(
      createProps({
        files: [
          makeFile({ id: 'f4', label: 'Cap. 4', number: 4 }),
          makeFile({ id: 'f5', label: 'Cap. 5', number: 5 }),
        ],
        progress: [
          makeProgress('f4', { completed: true, fraction: 1 }),
          makeProgress('f5', { completed: true, fraction: 1 }),
        ],
      }),
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Não lidos' }));
    const allReadHeading = screen.getByRole('heading', {
      level: 2,
      name: 'Todos os arquivos foram lidos',
    });
    expect(allReadHeading).toBeInTheDocument();
    expect(allReadHeading.parentElement?.querySelector('svg')).not.toBeNull();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('prunes hidden selected ids on the unread filter and selects only visible files', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const progress = [makeProgress('f3', { completed: true, fraction: 1 })];

    renderFileList(createProps({ files, progress }));
    enterSelectionMode();
    fireEvent.click(screen.getByRole('radio', { name: 'Não lidos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar todos' }));
    expect(selectionBar()).toHaveTextContent('2 selecionados');

    fireEvent.click(screen.getByRole('radio', { name: 'Todos' }));
    expect(selectionBar()).toHaveTextContent('2 selecionados');
    expect(screen.getByRole('checkbox', { name: 'Selecionar Cap. 3' })).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Selecionar todos' }));
    expect(selectionBar()).toHaveTextContent('3 selecionados');
    fireEvent.click(screen.getByRole('radio', { name: 'Não lidos' }));
    expect(selectionBar()).toHaveTextContent('2 selecionados');
  });

  it('reverses the file order with the sort button and returns to ascending', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1', sortIndex: 1 }),
      makeFile({ id: 'f2', label: 'Cap. 2', sortIndex: 2 }),
      makeFile({ id: 'f3', label: 'Cap. 3', sortIndex: 3 }),
    ];

    renderFileList(createProps({ files }));
    expect(getRows().map((row) => within(row).getByText(/^Cap\. \d$/).textContent)).toEqual([
      'Cap. 1',
      'Cap. 2',
      'Cap. 3',
    ]);

    const ascending = screen.getByRole('button', { name: 'Ordem crescente' });
    expect(ascending).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(ascending);

    const descending = screen.getByRole('button', { name: 'Ordem decrescente' });
    expect(descending).toHaveAttribute('aria-pressed', 'true');
    expect(getRows().map((row) => within(row).getByText(/^Cap\. \d$/).textContent)).toEqual([
      'Cap. 3',
      'Cap. 2',
      'Cap. 1',
    ]);

    fireEvent.click(descending);
    expect(screen.getByRole('button', { name: 'Ordem crescente' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(getRows().map((row) => within(row).getByText(/^Cap\. \d$/).textContent)).toEqual([
      'Cap. 1',
      'Cap. 2',
      'Cap. 3',
    ]);
  });
});

describe('FileList selection mode', () => {
  it('shows checkboxes, keeps links clickable and guards the bulk actions', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];
    const progress = [makeProgress('f2', { completed: true, fraction: 1 })];

    renderFileList(createProps({ files, progress }));
    enterSelectionMode();

    expect(screen.queryByRole('button', { name: 'Selecionar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Selecionar todos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ordem crescente' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Cancelar' })).toHaveLength(2);

    const row1 = getRow('Cap. 1');
    expect(within(row1).getByRole('checkbox', { name: 'Selecionar Cap. 1' })).toBeInTheDocument();
    expect(within(row1).getByRole('link')).toHaveAttribute('href', '/ler/f1');

    expect(selectionBar()).toHaveTextContent('0 selecionados');
    expect(barButton('Mover para obra…')).toBeDisabled();
    expect(barButton('Separar')).toBeDisabled();
    expect(barButton('Marcar como lido')).toBeDisabled();
    expect(barButton('Marcar como não lido')).toBeDisabled();
    expect(barButton('Excluir')).toBeDisabled();
    expect(barButton('Cancelar')).toBeEnabled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Cap. 1' }));
    expect(selectionBar()).toHaveTextContent('1 selecionado');
    expect(barButton('Mover para obra…')).toBeEnabled();
    expect(barButton('Separar')).toBeEnabled();
    expect(barButton('Marcar como lido')).toBeEnabled();
    expect(barButton('Marcar como não lido')).toBeEnabled();
    expect(barButton('Excluir')).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Selecionar todos' }));
    expect(screen.getByRole('checkbox', { name: 'Selecionar Cap. 1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Selecionar Cap. 2' })).toBeChecked();
    expect(selectionBar()).toHaveTextContent('2 selecionados');
    expect(barButton('Separar')).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Cap. 2' }));
    expect(selectionBar()).toHaveTextContent('1 selecionado');
    expect(barButton('Separar')).toBeEnabled();

    fireEvent.click(barButton('Cancelar'));
    expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Selecionar' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows only the Arquivo heading and row with its menu when the work has a single file', () => {
    renderFileList(createProps({ files: [makeFile({ id: 'f1', label: 'Cap. 1', number: 1 })] }));

    expect(screen.getByRole('heading', { level: 2, name: 'Arquivo' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Filtrar arquivos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ordem crescente' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Selecionar' })).not.toBeInTheDocument();
    expect(getRows()).toHaveLength(1);
    expect(
      within(getRow('Cap. 1')).getByRole('button', { name: 'Mais opções de Cap. 1' }),
    ).toBeInTheDocument();
  });

  it('leaves selection mode from the toolbar Cancelar', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];

    renderFileList(createProps({ files }));
    enterSelectionMode();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Cap. 1' }));
    expect(selectionBar()).toHaveTextContent('1 selecionado');

    const toolbarCancel = screen
      .getAllByRole('button', { name: 'Cancelar' })
      .find((button) => !selectionBar().contains(button));
    expect(toolbarCancel).toBeDefined();
    fireEvent.click(toolbarCancel!);

    expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Selecionar' })).toBeInTheDocument();
  });

  it('keeps keyboard focus when entering and leaving selection mode', () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];
    renderFileList(createProps({ files }));

    const select = screen.getByRole('button', { name: 'Selecionar' });
    select.focus();
    fireEvent.click(select);
    const toolbarCancel = screen
      .getAllByRole('button', { name: 'Cancelar' })
      .find((button) => !selectionBar().contains(button));
    expect(toolbarCancel).toHaveFocus();

    fireEvent.click(toolbarCancel!);
    expect(screen.getByRole('button', { name: 'Selecionar' })).toHaveFocus();
  });

  it('moves focus back to the row menu trigger when a menu action is chosen', async () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];
    renderFileList(createProps({ files }));
    const row = getRow('Cap. 1');
    const trigger = within(row).getByRole('button', { name: 'Mais opções de Cap. 1' });

    clickRowMenuItem(row, 'Marcar como lido');
    expect(trigger).toHaveFocus();
    await flushPromises();

    clickRowMenuItem(row, 'Detalhes do arquivo');
    const dialog = screen.getByRole('dialog', { name: 'Detalhes do arquivo' });
    const closeButtons = within(dialog).getAllByRole('button', { name: 'Fechar' });
    fireEvent.click(closeButtons[closeButtons.length - 1]!);
    expect(trigger).toHaveFocus();
  });

  it('calls bulk mark read with selected ids in file order and exits selection after resolve', async () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const onMarkRead = vi.fn(async () => {});

    renderFileList(createProps({ files, onMarkRead }));
    enterSelectionMode();
    selectFiles(['Cap. 3', 'Cap. 1']);
    expect(selectionBar()).toHaveTextContent('2 selecionados');

    fireEvent.click(barButton('Marcar como lido'));
    expect(onMarkRead).toHaveBeenCalledTimes(1);
    expect(onMarkRead).toHaveBeenCalledWith(['f1', 'f3']);

    await waitFor(() => expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Selecionar' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('calls bulk mark unread with the selected ids', async () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const onMarkUnread = vi.fn(async () => {});

    renderFileList(createProps({ files, onMarkUnread }));
    enterSelectionMode();
    selectFiles(['Cap. 1', 'Cap. 3']);

    fireEvent.click(barButton('Marcar como não lido'));
    expect(onMarkUnread).toHaveBeenCalledTimes(1);
    expect(onMarkUnread).toHaveBeenCalledWith(['f1', 'f3']);

    await waitFor(() => expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument());
  });

  it('calls bulk Separar with the selected ids', async () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const onSplit = vi.fn(async () => {});

    renderFileList(createProps({ files, onSplit }));
    enterSelectionMode();
    selectFiles(['Cap. 1', 'Cap. 3']);

    fireEvent.click(barButton('Separar'));
    expect(onSplit).toHaveBeenCalledTimes(1);
    expect(onSplit).toHaveBeenCalledWith(['f1', 'f3']);

    await waitFor(() => expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument());
  });

  it('confirms bulk deletion with the count and deletes the selected ids', async () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const onDelete = vi.fn(async () => {});

    renderFileList(createProps({ files, onDelete }));
    enterSelectionMode();
    selectFiles(['Cap. 1', 'Cap. 3']);
    fireEvent.click(barButton('Excluir'));

    const dialog = screen.getByRole('dialog', { name: 'Excluir' });
    expect(
      within(dialog).getByText('Excluir 2 arquivos? Eles serão apagados deste aparelho.'),
    ).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(['f1', 'f3']);

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Excluir' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument();
  });

  it('opens the move dialog for selected files and calls onMove with the chosen work', async () => {
    await resetDbForTests();
    const target = await workRepo.create(
      workInput({ title: 'Outra Obra', sortTitle: toSortTitle('Outra Obra'), kind: 'book' }),
    );
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
      makeFile({ id: 'f3', label: 'Cap. 3' }),
    ];
    const onMove = vi.fn(async () => {});

    renderFileList(createProps({ files, onMove }));
    enterSelectionMode();
    selectFiles(['Cap. 1', 'Cap. 3']);
    fireEvent.click(barButton('Mover para obra…'));

    const dialog = screen.getByRole('dialog', { name: 'Mover para obra' });
    const radio = await within(dialog).findByRole('radio', { name: /Outra Obra/ });
    fireEvent.click(radio);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mover' }));

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(['f1', 'f3'], expect.objectContaining({ id: target.id }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Mover para obra' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument();
  });

  it('disables all actions and blocks closing while the action is pending, then resets', async () => {
    const files = [
      makeFile({ id: 'f1', label: 'Cap. 1' }),
      makeFile({ id: 'f2', label: 'Cap. 2' }),
    ];
    const deferred = createDeferred();
    const onDelete = vi.fn(() => deferred.promise);

    renderFileList(createProps({ files, onDelete }));
    enterSelectionMode();
    selectFiles(['Cap. 1']);
    fireEvent.click(barButton('Excluir'));

    const dialog = screen.getByRole('dialog', { name: 'Excluir' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledWith(['f1']);

    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    const confirmDeleteButton = within(dialog).getByRole('button', { name: 'Excluir' });
    expect(confirmDeleteButton).toHaveAttribute('aria-busy', 'true');
    expect(confirmDeleteButton).not.toBeDisabled();
    expect(barButton('Mover para obra…')).toBeDisabled();
    expect(barButton('Separar')).toBeDisabled();
    expect(barButton('Marcar como lido')).toBeDisabled();
    expect(barButton('Marcar como não lido')).toBeDisabled();
    expect(barButton('Excluir')).toBeDisabled();
    expect(barButton('Cancelar')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Selecionar todos' })).toBeDisabled();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Excluir' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferred.resolve();
    });

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Excluir' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Selecionar' })).toBeEnabled();
  });
});

describe('FileList tabs, search, current row and phone rules', () => {
  it('shows tabs only for mixed loose volumes and numbered chapters, putting Vol. · Cap. and unnumbered in Capítulos', () => {
    const files = [
      makeFile({ id: 'v1', label: 'Vol. 1', volume: 1, number: null, sortIndex: 1 }),
      makeFile({ id: 'c1', label: 'Cap. 1', volume: 1, number: 1, sortIndex: 1 }),
      makeFile({ id: 'vc10', label: 'Vol. 2 · Cap. 10', volume: 2, number: 10, sortIndex: 10 }),
      makeFile({ id: 'extra', label: 'Extra', volume: null, number: null, sortIndex: 11 }),
      makeFile({ id: 'v2', label: 'Vol. 2', volume: 2, number: null, sortIndex: 2 }),
    ];

    renderFileList(createProps({ files }));

    const tablist = screen.getByRole('tablist', { name: 'Capítulos e volumes' });
    const chaptersTab = within(tablist).getByRole('tab', { name: 'Capítulos' });
    const volumesTab = within(tablist).getByRole('tab', { name: 'Volumes' });
    expect(chaptersTab).toHaveAttribute('aria-selected', 'true');
    expect(volumesTab).toHaveAttribute('aria-selected', 'false');

    const panel = screen.getByRole('tabpanel', { name: 'Capítulos' });
    expect(within(panel).getByText('Cap. 1')).toBeInTheDocument();
    expect(within(panel).getByText('Vol. 2 · Cap. 10')).toBeInTheDocument();
    expect(within(panel).getByText('Extra')).toBeInTheDocument();
    expect(within(panel).queryByText('Vol. 1')).not.toBeInTheDocument();
    expect(within(panel).queryByText('Vol. 2')).not.toBeInTheDocument();

    fireEvent.click(volumesTab);
    expect(volumesTab).toHaveAttribute('aria-selected', 'true');
    const volumesPanel = screen.getByRole('tabpanel', { name: 'Volumes' });
    expect(
      within(volumesPanel)
        .getAllByRole('listitem')
        .map((row) => within(row).getByText(/^Vol\. \d$/).textContent),
    ).toEqual(['Vol. 1', 'Vol. 2']);
    expect(within(volumesPanel).queryByText('Vol. 2 · Cap. 10')).not.toBeInTheDocument();
  });

  it('omits tabs for only Vol. · Cap., only loose volumes, only chapters, or volumes + unnumbered', () => {
    const cases: { files: WorkFile[]; heading: string }[] = [
      {
        files: [
          makeFile({ id: 'a', label: 'Vol. 1 · Cap. 1', volume: 1, number: 1, sortIndex: 1 }),
          makeFile({ id: 'b', label: 'Vol. 2 · Cap. 10', volume: 2, number: 10, sortIndex: 10 }),
        ],
        heading: 'Capítulos',
      },
      {
        files: [
          makeFile({ id: 'a', label: 'Vol. 1', volume: 1, number: null, sortIndex: 1 }),
          makeFile({ id: 'b', label: 'Vol. 2', volume: 2, number: null, sortIndex: 2 }),
        ],
        heading: 'Volumes',
      },
      {
        files: [
          makeFile({ id: 'a', label: 'Cap. 1', volume: null, number: 1, sortIndex: 1 }),
          makeFile({ id: 'b', label: 'Cap. 2', volume: null, number: 2, sortIndex: 2 }),
        ],
        heading: 'Capítulos',
      },
      {
        files: [
          makeFile({ id: 'a', label: 'Vol. 1', volume: 1, number: null, sortIndex: 1 }),
          makeFile({ id: 'b', label: 'Extra', volume: null, number: null, sortIndex: 2 }),
        ],
        heading: 'Arquivos',
      },
    ];

    for (const testCase of cases) {
      cleanup();
      renderFileList(createProps({ files: testCase.files }));
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 2, name: testCase.heading })).toBeInTheDocument();
    }
  });

  it('opens on the tab of the current file and marks the current row link with aria-current="true"', () => {
    const files = [
      makeFile({ id: 'c1', label: 'Cap. 1', number: 1, volume: null, sortIndex: 1 }),
      makeFile({ id: 'v1', label: 'Vol. 1', number: null, volume: 1, sortIndex: 1 }),
      makeFile({ id: 'v2', label: 'Vol. 2', number: null, volume: 2, sortIndex: 2 }),
    ];
    const progress = [
      makeProgress('v2', {
        locator: { type: 'cbz', pageIndex: 13, total: 24 },
        fraction: 14 / 24,
        lastReadAt: '2026-04-01T10:00:00.000Z',
      }),
    ];

    renderFileList(createProps({ files, progress }));

    expect(screen.getByRole('tab', { name: 'Volumes' })).toHaveAttribute('aria-selected', 'true');
    const currentRow = getRow('Vol. 2');
    expect(within(currentRow).getByRole('link')).toHaveAttribute('aria-current', 'true');
    expect(within(currentRow).getByText('Pág. 14 de 24')).toBeInTheDocument();
    expect(within(getRow('Vol. 1')).getByRole('link')).not.toHaveAttribute('aria-current');
  });

  it('clears selection and search when changing tabs and compares Separar against all files of the work', () => {
    const files = [
      makeFile({ id: 'c1', label: 'Cap. 1', number: 1, volume: 1, sortIndex: 1 }),
      makeFile({ id: 'c2', label: 'Cap. 2', number: 2, volume: 1, sortIndex: 2 }),
      makeFile({ id: 'v1', label: 'Vol. 1', number: null, volume: 1, sortIndex: 1 }),
      makeFile({ id: 'v2', label: 'Vol. 2', number: null, volume: 2, sortIndex: 2 }),
    ];

    renderFileList(createProps({ files }));

    const search = screen.getByRole('searchbox', { name: 'Capítulo nº' });
    fireEvent.change(search, { target: { value: '1' } });
    expect(getRows()).toHaveLength(1);

    enterSelectionMode();
    selectFiles(['Cap. 1']);
    expect(selectionBar()).toHaveTextContent('1 selecionado');

    fireEvent.click(screen.getByRole('tab', { name: 'Volumes' }));
    expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Volume nº' })).toHaveValue('');
    expect(getRows()).toHaveLength(2);

    // Selecting every file in the Volumes tab (2 of 4 total) still enables Separar.
    enterSelectionMode();
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar todos' }));
    expect(selectionBar()).toHaveTextContent('2 selecionados');
    expect(barButton('Separar')).toBeEnabled();
  });

  it('searches by decimal prefix on chapter or volume number, supporting both dot and comma, and shows noNumber on miss', () => {
    const files = [
      makeFile({ id: 'c1', label: 'Cap. 1', number: 1, volume: 1, sortIndex: 1 }),
      makeFile({ id: 'c2', label: 'Cap. 2', number: 2, volume: 1, sortIndex: 2 }),
      makeFile({ id: 'c10', label: 'Cap. 10', number: 10, volume: 1, sortIndex: 10 }),
      makeFile({ id: 'c105', label: 'Cap. 10.5', number: 10.5, volume: 1, sortIndex: 10.5 }),
      makeFile({ id: 'c12', label: 'Cap. 12', number: 12, volume: 2, sortIndex: 12 }),
      makeFile({ id: 'v1', label: 'Vol. 1', volume: 1, number: null, sortIndex: 1 }),
      makeFile({ id: 'v12', label: 'Vol. 12', volume: 12, number: null, sortIndex: 12 }),
    ];

    renderFileList(createProps({ files }));

    const chapterSearch = screen.getByRole('searchbox', { name: 'Capítulo nº' });
    expect(chapterSearch).toHaveAttribute('inputmode', 'decimal');

    fireEvent.change(chapterSearch, { target: { value: '1' } });
    expect(getRows()).toHaveLength(4);
    expect(screen.queryByText('Cap. 2')).not.toBeInTheDocument();

    fireEvent.change(chapterSearch, { target: { value: '10' } });
    expect(getRows()).toHaveLength(2);
    expect(screen.getByText('Cap. 10')).toBeInTheDocument();
    expect(screen.getByText('Cap. 10.5')).toBeInTheDocument();

    fireEvent.change(chapterSearch, { target: { value: '10.5' } });
    expect(getRows()).toHaveLength(1);
    expect(screen.getByText('Cap. 10.5')).toBeInTheDocument();

    fireEvent.change(chapterSearch, { target: { value: '10,5' } });
    expect(getRows()).toHaveLength(1);
    expect(screen.getByText('Cap. 10.5')).toBeInTheDocument();

    fireEvent.change(chapterSearch, { target: { value: '99' } });
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByText('Nada com o número 99')).toBeInTheDocument();

    // Switch to Volumes tab and search by volume number.
    fireEvent.click(screen.getByRole('tab', { name: 'Volumes' }));
    const volumeSearch = screen.getByRole('searchbox', { name: 'Volume nº' });
    fireEvent.change(volumeSearch, { target: { value: '12' } });
    expect(getRows()).toHaveLength(1);
    expect(screen.getByText('Vol. 12')).toBeInTheDocument();
  });

  it('on phone hides search up to 20 files, shows it above 20, and renders Selecionar as an icon button', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query !== DESKTOP_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const twentyFiles = Array.from({ length: 20 }, (_, index) =>
      makeFile({
        id: `p-${index + 1}`,
        label: `Cap. ${index + 1}`,
        number: index + 1,
        sortIndex: index + 1,
      }),
    );
    const { unmount } = renderFileList(createProps({ files: twentyFiles }));

    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    const selectBtn = screen.getByRole('button', { name: 'Selecionar' });
    expect(selectBtn).toHaveAttribute('aria-label', 'Selecionar');
    expect(selectBtn.querySelector('svg')).not.toBeNull();
    unmount();

    const twentyOneFiles = [
      ...twentyFiles,
      makeFile({ id: 'p-21', label: 'Cap. 21', number: 21, sortIndex: 21 }),
    ];
    renderFileList(createProps({ files: twentyOneFiles }));
    expect(screen.getByRole('searchbox', { name: 'Capítulo nº' })).toBeInTheDocument();
  });
});
