import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import {
  effectiveDirection,
  toSortTitle,
  type FileFormat,
  type Work,
  type WorkFile,
  type WorkKind,
  defaultWorkFields,
  DEFAULT_READER_SETTINGS,
} from '@estante/shared';
import { ROUTES } from '../../app/routes';
import {
  FEEDBACK_LABELS,
  FILE_LIST_LABELS,
  LOADING_LABELS,
  WORK_LABELS,
} from '../../constants/labels';
import { mockViewport, renderApp } from '../../app/test-utils';
import { initAppSettings } from '../../data/app-settings-init';
import { resetDbForTests } from '../../data/db';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import {
  loadWorkDetails,
  progressRepo,
  readerSettingsRepo,
  useWorkDetails,
  workFileRepo,
  workRepo,
} from '../../data/repos';
import { ToastProvider } from '../../ui';
import type { FileListProps } from './file-list';
import { SynopsisCard } from './synopsis-card';
import { WorkDetailsCard } from './work-details-card';
import { WorkPage } from './work-page';

const realHooks = vi.hoisted(() => ({
  useWorkDetails: null as
    null | ((workId: string) => import('../../data/repos').WorkDetails | null | undefined),
}));

vi.mock('../../data/repos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/repos')>();
  realHooks.useWorkDetails = actual.useWorkDetails;
  return {
    ...actual,
    useWorkDetails: vi.fn(actual.useWorkDetails),
  };
});

let latestFileListProps: FileListProps | null = null;

vi.mock('./file-list', () => ({
  FileList: (props: FileListProps) => {
    latestFileListProps = props;
    return (
      <div
        data-testid="file-list-stub"
        data-count={props.files.length}
        data-busy={String(props.busy)}
      />
    );
  },
}));

let hashCounter = 1;
let store: MemoryFileStore;

function nextHash(): string {
  const hex = hashCounter.toString(16).padStart(64, '0');
  hashCounter += 1;
  return hex;
}

interface SeedFileSpec {
  label: string;
  format?: FileFormat;
  sizeBytes?: number;
  number?: number | null;
  volume?: number | null;
  title?: string | null;
  withBlob?: boolean;
}

interface SeedWorkInput {
  title: string;
  kind?: WorkKind;
  seriesKey?: string | null;
  authors?: string[];
  description?: string | null;
  genres?: string[];
  year?: number | null;
  files?: SeedFileSpec[];
}

async function seedWork({
  title,
  kind = 'manga',
  seriesKey = null,
  authors = [],
  description = null,
  genres = [],
  year = null,
  files: fileSpecs,
}: SeedWorkInput): Promise<{ work: Work; files: WorkFile[] }> {
  const defaultFormat: FileFormat = kind === 'book' ? 'epub' : kind === 'document' ? 'pdf' : 'cbz';
  const specs: SeedFileSpec[] = fileSpecs ?? [
    { label: 'Cap. 1', format: defaultFormat, number: 1 },
  ];

  const work = await workRepo.create({
    title,
    sortTitle: toSortTitle(title),
    seriesKey,
    kind,
    authors,
    description,
    genres,
    year,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
  });

  const createdFiles: WorkFile[] = [];
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    if (!spec) continue;
    const format = spec.format ?? defaultFormat;
    const hash = nextHash();
    const storageKey = `files/${work.id}-${i}.${format}`;
    const sizeBytes = spec.sizeBytes ?? 1024;

    if (spec.withBlob) {
      await store.put(storageKey, new Blob([new Uint8Array(sizeBytes)]));
    }

    const file = await workFileRepo.create({
      workId: work.id,
      fileName: `${toSortTitle(title).replace(/\s+/g, '-')}-${i + 1}.${format}`,
      format,
      originalFormat: format,
      sizeBytes,
      sourceSha256: hash,
      sha256: hash,
      storageKey,
      coverKey: null,
      label: spec.label,
      title: spec.title ?? null,
      number: spec.number ?? i + 1,
      volume: spec.volume ?? null,
      sortIndex: i + 1,
      pageCount: format === 'epub' ? null : 24,
      importedAt: new Date(2026, 0, 1 + i).toISOString(),
    });
    createdFiles.push(file);
  }

  return { work, files: createdFiles };
}

function createDeferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(async () => {
  vi.useRealTimers();
  hashCounter = 1;
  latestFileListProps = null;
  window.localStorage.clear();
  await resetDbForTests();
  await initAppSettings();
  store = new MemoryFileStore();
  setFileStore(store);
  mockViewport(true);

  const real = realHooks.useWorkDetails;
  if (real !== null) {
    vi.mocked(useWorkDetails).mockReset();
    vi.mocked(useWorkDetails).mockImplementation(real);
  }

  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  setFileStore(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

function renderWorkPage(path: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      { path: ROUTES.work, element: <WorkPage /> },
      { path: ROUTES.library, element: <div>Biblioteca</div> },
    ],
    { initialEntries: [path] },
  );
  render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  return router;
}

describe('WorkPage (/obra/:workId)', () => {
  describe('loading skeleton', () => {
    it('shows no skeleton at 100 ms and swaps straight to the work when data arrives before 200 ms', async () => {
      const { work } = await seedWork({
        title: 'Obra Rápida',
        description: 'Sinopse de teste.',
      });
      const loaded = await loadWorkDetails(work.id);

      let currentDetails: typeof loaded | undefined = undefined;
      vi.mocked(useWorkDetails).mockImplementation(() => currentDetails);
      vi.useFakeTimers();

      let triggerUpdate: (() => void) | null = null;
      function WorkPageHarness() {
        const [, setTick] = useState(0);
        triggerUpdate = () => setTick((n) => n + 1);
        return <WorkPage />;
      }

      const router = createMemoryRouter([{ path: ROUTES.work, element: <WorkPageHarness /> }], {
        initialEntries: [`/obra/${work.id}`],
      });
      render(
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>,
      );

      expect(screen.getByRole('heading', { level: 1, name: 'Obra' })).toBeInTheDocument();
      expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(100);
      });

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByText(LOADING_LABELS.work)).not.toBeInTheDocument();
      expect(screen.queryByText(WORK_LABELS.notFound)).not.toBeInTheDocument();
      expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

      currentDetails = loaded;
      act(() => {
        triggerUpdate?.();
      });

      expect(screen.getByRole('heading', { level: 1, name: 'Obra Rápida' })).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('shows the work skeleton past 200 ms, announces status at 1 s, then swaps to content', async () => {
      const { work } = await seedWork({
        title: 'Obra Lenta',
        description: 'Sinopse longa de exemplo.',
      });
      const loaded = await loadWorkDetails(work.id);

      let currentDetails: typeof loaded | undefined = undefined;
      vi.mocked(useWorkDetails).mockImplementation(() => currentDetails);
      vi.useFakeTimers();

      let triggerUpdate: (() => void) | null = null;
      function WorkPageHarness() {
        const [, setTick] = useState(0);
        triggerUpdate = () => setTick((n) => n + 1);
        return <WorkPage />;
      }

      const router = createMemoryRouter([{ path: ROUTES.work, element: <WorkPageHarness /> }], {
        initialEntries: [`/obra/${work.id}`],
      });
      render(
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>,
      );

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(document.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);

      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(screen.getByRole('status')).toHaveTextContent(LOADING_LABELS.work);
      expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
      expect(screen.queryByText(WORK_LABELS.notFound)).not.toBeInTheDocument();
      // Static section headings render immediately in the accessibility tree (not aria-hidden);
      // the data-dependent files heading stays a skeleton block instead of guessing a label.
      const synopsisHeading = screen.getByRole('heading', { level: 2, name: WORK_LABELS.synopsis });
      expect(synopsisHeading).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: WORK_LABELS.details }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { level: 2, name: FILE_LIST_LABELS.files }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { level: 2, name: FILE_LIST_LABELS.chapters }),
      ).not.toBeInTheDocument();
      // Synopsis skeleton reserves 4 clamped lines plus the "Mostrar mais" toggle slot.
      const synopsisCard = synopsisHeading.closest('section');
      expect(synopsisCard).not.toBeNull();
      expect(synopsisCard!.querySelectorAll('[aria-hidden="true"] > span > span')).toHaveLength(4);
      expect(synopsisCard!.children).toHaveLength(3);

      currentDetails = loaded;
      act(() => {
        triggerUpdate?.();
      });

      expect(screen.getByRole('heading', { level: 1, name: 'Obra Lenta' })).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('never shows a skeleton when the work is not found', () => {
      vi.mocked(useWorkDetails).mockReturnValue(null);
      vi.useFakeTimers();

      renderWorkPage('/obra/id-inexistente');

      act(() => {
        vi.advanceTimersByTime(1000);
      });

      expect(screen.getByText(WORK_LABELS.notFound)).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByText(LOADING_LABELS.work)).not.toBeInTheDocument();
    });
  });

  describe('hero CTA resolution', () => {
    it('shows "Começar a ler" pointing to the first file when there is no progress', async () => {
      const { work, files } = await seedWork({
        title: 'Crônicas da Neblina',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }],
      });

      await renderApp(`/obra/${work.id}`);

      const cta = await screen.findByRole('link', { name: 'Começar a ler' });
      expect(cta).toHaveAttribute('href', `/ler/${files[0]?.id}`);
    });

    it('shows "Continuar · <label>" for a single file in progress', async () => {
      const { work, files } = await seedWork({
        title: 'Crônicas da Neblina',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }],
      });
      await progressRepo.recordReadingSession({
        workFileId: files[1]!.id,
        locator: { type: 'cbz', pageIndex: 4, total: 24 },
        fraction: 5 / 24,
        reachedEnd: false,
      });

      await renderApp(`/obra/${work.id}`);

      const cta = await screen.findByRole('link', { name: 'Continuar · Cap. 2' });
      expect(cta).toHaveAttribute('href', `/ler/${files[1]?.id}`);
    });

    it('picks the most recently read file when two files are in progress', async () => {
      const { work, files } = await seedWork({
        title: 'Crônicas da Neblina',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }, { label: 'Cap. 3' }],
      });

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-02-01T10:00:00.000Z'));
      await progressRepo.recordReadingSession({
        workFileId: files[2]!.id,
        locator: { type: 'cbz', pageIndex: 2, total: 24 },
        fraction: 3 / 24,
        reachedEnd: false,
      });
      vi.setSystemTime(new Date('2026-02-02T10:00:00.000Z'));
      await progressRepo.recordReadingSession({
        workFileId: files[0]!.id,
        locator: { type: 'cbz', pageIndex: 7, total: 24 },
        fraction: 8 / 24,
        reachedEnd: false,
      });
      vi.useRealTimers();

      await renderApp(`/obra/${work.id}`);

      const cta = await screen.findByRole('link', { name: 'Continuar · Cap. 1' });
      expect(cta).toHaveAttribute('href', `/ler/${files[0]?.id}`);
    });

    it('continues on the next unread file after files marked read by hand', async () => {
      const { work, files } = await seedWork({
        title: 'Crônicas da Neblina',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }, { label: 'Cap. 3' }],
      });
      await progressRepo.markRead([files[0]!.id, files[1]!.id]);

      await renderApp(`/obra/${work.id}`);

      const cta = await screen.findByRole('link', { name: 'Continuar · Cap. 3' });
      expect(cta).toHaveAttribute('href', `/ler/${files[2]?.id}`);
    });

    it('shows "Ler novamente" pointing to the first file when every file is completed', async () => {
      const { work, files } = await seedWork({
        title: 'Crônicas da Neblina',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }],
      });
      await progressRepo.markRead(files.map((file) => file.id));

      await renderApp(`/obra/${work.id}`);

      const cta = await screen.findByRole('link', { name: 'Ler novamente' });
      expect(cta).toHaveAttribute('href', `/ler/${files[0]?.id}`);
    });
  });

  describe('edit work and reading direction', () => {
    it('renames a work, updates sortTitle, preserves seriesKey and rejects an empty title', async () => {
      const { work } = await seedWork({
        title: 'Crônicas da Neblina',
        seriesKey: 'cronicas-da-neblina',
        description: 'Sinopse original',
      });

      await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Crônicas da Neblina' });

      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));

      const dialog = screen.getByRole('dialog', { name: 'Editar obra' });
      const titleInput = within(dialog).getByLabelText('Título');
      const descriptionInput = within(dialog).getByLabelText('Sinopse');

      fireEvent.change(titleInput, { target: { value: '   ' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

      expect(within(dialog).getByRole('alert')).toHaveTextContent('Digite um título.');
      expect((await workRepo.get(work.id))?.title).toBe('Crônicas da Neblina');

      fireEvent.change(titleInput, { target: { value: '  Árvore do Vento  ' } });
      fireEvent.change(descriptionInput, { target: { value: '   ' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Editar obra' })).not.toBeInTheDocument();
      });

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Árvore do Vento' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Sinopse' })).not.toBeInTheDocument();

      const updated = await workRepo.get(work.id);
      expect(updated?.title).toBe('Árvore do Vento');
      expect(updated?.sortTitle).toBe(toSortTitle('Árvore do Vento'));
      expect(updated?.seriesKey).toBe('cronicas-da-neblina');
      expect(updated?.description).toBeNull();
    });

    it('flips effective direction on HQ → Mangá when direction is null, and keeps explicit direction when set', async () => {
      const { work } = await seedWork({
        title: 'Estrela do Sul',
        kind: 'comic',
        files: [{ label: 'Cap. 1', format: 'cbz' }],
      });

      await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Estrela do Sul' });

      const initialDetails = await loadWorkDetails(work.id);
      expect(effectiveDirection(initialDetails!.readerSettings, initialDetails!.work.kind)).toBe(
        'ltr',
      );

      // Change HQ -> Mangá while stored direction is null.
      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
      let editDialog = screen.getByRole('dialog', { name: 'Editar obra' });
      fireEvent.click(within(editDialog).getByRole('radio', { name: 'Mangá' }));
      fireEvent.click(within(editDialog).getByRole('button', { name: 'Salvar' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Editar obra' })).not.toBeInTheDocument();
      });
      await waitFor(async () => {
        const afterManga = await loadWorkDetails(work.id);
        expect(afterManga?.work.kind).toBe('manga');
        expect(effectiveDirection(afterManga!.readerSettings, afterManga!.work.kind)).toBe('rtl');
      });

      // Now explicitly pick LTR in reader settings, switch back to HQ and then to Mangá: LTR stays.
      await readerSettingsRepo.save(work.id, {
        visual: { ...DEFAULT_READER_SETTINGS.visual, direction: 'ltr' },
        text: { ...DEFAULT_READER_SETTINGS.text },
      });

      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
      editDialog = screen.getByRole('dialog', { name: 'Editar obra' });
      fireEvent.click(within(editDialog).getByRole('radio', { name: 'HQ' }));
      fireEvent.click(within(editDialog).getByRole('button', { name: 'Salvar' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Editar obra' })).not.toBeInTheDocument();
      });
      await waitFor(async () => {
        expect((await workRepo.get(work.id))?.kind).toBe('comic');
      });

      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
      editDialog = screen.getByRole('dialog', { name: 'Editar obra' });
      fireEvent.click(within(editDialog).getByRole('radio', { name: 'Mangá' }));
      fireEvent.click(within(editDialog).getByRole('button', { name: 'Salvar' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Editar obra' })).not.toBeInTheDocument();
      });
      await waitFor(async () => {
        const afterSecondManga = await loadWorkDetails(work.id);
        expect(afterSecondManga?.work.kind).toBe('manga');
        expect(
          effectiveDirection(afterSecondManga!.readerSettings, afterSecondManga!.work.kind),
        ).toBe('ltr');
      });

      // Choosing "Padrão do tipo" in settings stores null again and resolves back to RTL.
      fireEvent.click(screen.getByRole('button', { name: 'Configurações de leitura' }));
      const settingsDialog = screen.getByRole('dialog', { name: 'Configurações' });
      fireEvent.click(within(settingsDialog).getByRole('radio', { name: 'Padrão do tipo (RTL)' }));

      await waitFor(async () => {
        const afterReset = await loadWorkDetails(work.id);
        expect(afterReset?.readerSettings?.visual.direction).toBeNull();
        expect(effectiveDirection(afterReset!.readerSettings, afterReset!.work.kind)).toBe('rtl');
      });
    });
  });

  describe('reader settings visibility and sections', () => {
    it('hides the reader settings button for a PDF-only work', async () => {
      const { work } = await seedWork({
        title: 'Manual Técnico',
        kind: 'document',
        files: [{ label: 'Parte 1', format: 'pdf' }],
      });

      await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Manual Técnico' });

      expect(
        screen.queryByRole('button', { name: 'Configurações de leitura' }),
      ).not.toBeInTheDocument();
    });

    it('shows only visual sections for CBZ-only and only text sections for EPUB-only works', async () => {
      const { work: cbzWork } = await seedWork({
        title: 'Obra Visual',
        kind: 'manga',
        files: [{ label: 'Cap. 1', format: 'cbz' }],
      });
      const { work: epubWork } = await seedWork({
        title: 'Obra Texto',
        kind: 'book',
        files: [{ label: 'Livro 1', format: 'epub' }],
      });

      const router = await renderApp(`/obra/${cbzWork.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Obra Visual' });

      fireEvent.click(screen.getByRole('button', { name: 'Configurações de leitura' }));
      let dialog = screen.getByRole('dialog', { name: 'Configurações' });
      expect(within(dialog).getByText('Layout')).toBeInTheDocument();
      expect(within(dialog).queryByText('Texto')).not.toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Concluir' }));

      await act(async () => {
        await router.navigate(`/obra/${epubWork.id}`);
      });
      await screen.findByRole('heading', { level: 1, name: 'Obra Texto' });

      fireEvent.click(screen.getByRole('button', { name: 'Configurações de leitura' }));
      dialog = screen.getByRole('dialog', { name: 'Configurações' });
      expect(within(dialog).getByText('Texto')).toBeInTheDocument();
      expect(within(dialog).queryByText('Layout')).not.toBeInTheDocument();
    });
  });

  describe('not-found state', () => {
    it('shows "Obra não encontrada ou removida" for an unknown id and navigates back to /', async () => {
      const router = await renderApp('/obra/id-inexistente');

      expect(await screen.findByText('Obra não encontrada ou removida')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Voltar para a Biblioteca' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
    });

    it('shows not-found for a soft-deleted work', async () => {
      const { work } = await seedWork({ title: 'Obra Apagada' });
      await workRepo.softDeleteWork(work.id);

      await renderApp(`/obra/${work.id}`);

      expect(await screen.findByText('Obra não encontrada ou removida')).toBeInTheDocument();
    });
  });

  describe('removal flow and file list callbacks', () => {
    it('never flashes not-found while softDeleteWork is pending, frees FileStore space, and lands on / with toast', async () => {
      const { work } = await seedWork({
        title: 'Obra Removível',
        files: [{ label: 'Cap. 1', sizeBytes: 2048, withBlob: true }],
      });
      expect((await store.usage()).usedBytes).toBe(2048);

      const originalSoftDeleteWork = workRepo.softDeleteWork.bind(workRepo);
      const deferred = createDeferred<void>();
      vi.spyOn(workRepo, 'softDeleteWork').mockImplementation(async (id) => {
        await originalSoftDeleteWork(id);
        await deferred.promise;
      });

      const router = await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Obra Removível' });

      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir obra' }));

      const confirmDialog = screen.getByRole('dialog', { name: 'Excluir obra' });
      expect(
        within(confirmDialog).getByText(
          'Excluir “Obra Removível”? Os arquivos serão apagados deste aparelho.',
        ),
      ).toBeInTheDocument();

      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Excluir' }));

      // Wait until IndexedDB soft-delete committed and live query would emit null.
      await waitFor(async () => {
        expect(await loadWorkDetails(work.id)).toBeNull();
      });

      // While the repo promise is still unresolved, the page stays on the last details and never flashes not-found or skeleton.
      expect(screen.queryByText('Obra não encontrada ou removida')).not.toBeInTheDocument();
      expect(screen.queryByText(LOADING_LABELS.work)).not.toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1, name: 'Obra Removível' })).toBeInTheDocument();

      await act(async () => {
        deferred.resolve();
        await deferred.promise;
      });

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
      expect(router.state.historyAction).toBe('REPLACE');
      expect(screen.getByText('Obra removida')).toBeInTheDocument();
      expect((await store.usage()).usedBytes).toBe(0);
    });

    it('clears the removing flag, keeps the confirm dialog usable, and retries deletion without flashing not-found', async () => {
      const { work } = await seedWork({ title: 'Obra Protegida' });
      const originalSoftDeleteWork = workRepo.softDeleteWork.bind(workRepo);
      const deferred = createDeferred<void>();
      const spy = vi
        .spyOn(workRepo, 'softDeleteWork')
        .mockRejectedValueOnce(new Error('disk full'))
        .mockImplementationOnce(async (id) => {
          await originalSoftDeleteWork(id);
          await deferred.promise;
        });

      const router = await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Obra Protegida' });

      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir obra' }));
      const confirmDialog = screen.getByRole('dialog', { name: 'Excluir obra' });
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Excluir' }));

      expect(await screen.findByText(FEEDBACK_LABELS.deleteWorkFailed)).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(`/obra/${work.id}`);
      // Dialog stays open and usable alongside the error toast.
      expect(screen.getByRole('dialog', { name: 'Excluir obra' })).toBeInTheDocument();
      expect(within(confirmDialog).getByRole('button', { name: 'Cancelar' })).toBeEnabled();

      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

      await waitFor(async () => {
        expect(await loadWorkDetails(work.id)).toBeNull();
      });
      expect(screen.queryByText(WORK_LABELS.notFound)).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1, name: 'Obra Protegida' })).toBeInTheDocument();

      await act(async () => {
        deferred.resolve();
        await deferred.promise;
      });

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
      expect(router.state.historyAction).toBe('REPLACE');
      expect(screen.getByText(WORK_LABELS.removed)).toBeInTheDocument();
      expect(screen.queryByText(FEEDBACK_LABELS.deleteWorkFailed)).not.toBeInTheDocument();
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('retries a failed work deletion even after leaving the work page', async () => {
      const { work } = await seedWork({ title: 'Obra Deletada Fora' });
      const spy = vi
        .spyOn(workRepo, 'softDeleteWork')
        .mockRejectedValueOnce(new Error('tx failed'));

      const router = await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Obra Deletada Fora' });

      fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir obra' }));
      const confirmDialog = screen.getByRole('dialog', { name: 'Excluir obra' });
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Excluir' }));

      expect(await screen.findByText(FEEDBACK_LABELS.deleteWorkFailed)).toBeInTheDocument();
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Cancelar' }));

      await act(async () => {
        await router.navigate('/novos');
      });
      await screen.findByRole('heading', { level: 1, name: 'Novos' });

      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

      expect(await screen.findByText(WORK_LABELS.removed)).toBeInTheDocument();
      expect(await workRepo.get(work.id)).toBeUndefined();
      // Stays on /novos instead of yanking the user back to /.
      expect(router.state.location.pathname).toBe('/novos');
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('deletes the last file through the page callback without flashing and ends on /', async () => {
      const { work, files } = await seedWork({
        title: 'Volume Único',
        files: [{ label: 'Vol. 1', sizeBytes: 1024, withBlob: true }],
      });

      const router = await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Volume Único' });
      expect(latestFileListProps).not.toBeNull();

      await act(async () => {
        await latestFileListProps!.onDelete([files[0]!.id]);
      });

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
      expect(router.state.historyAction).toBe('REPLACE');
      expect(screen.getByText('Obra removida')).toBeInTheDocument();
      expect(screen.queryByText('Obra não encontrada ou removida')).not.toBeInTheDocument();
      expect((await store.usage()).usedBytes).toBe(0);
    });

    it('navigates to the target work when moving all files empties the current work', async () => {
      const { work: source, files: sourceFiles } = await seedWork({
        title: 'Obra Origem',
        files: [{ label: 'Cap. 1' }],
      });
      const { work: target } = await seedWork({
        title: 'Obra Destino',
        files: [{ label: 'Cap. 2' }],
      });

      const router = await renderApp(`/obra/${source.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Obra Origem' });
      expect(latestFileListProps).not.toBeNull();

      await act(async () => {
        await latestFileListProps!.onMove([sourceFiles[0]!.id], target);
      });

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/obra/${target.id}`);
      });
      expect(router.state.historyAction).toBe('REPLACE');
      expect(screen.getByText('Arquivos movidos para “Obra Destino”')).toBeInTheDocument();
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Obra Destino' }),
      ).toBeInTheDocument();
    });

    it('stays on the current work for partial move and split, with an Abrir toast action', async () => {
      const { work: source, files: sourceFiles } = await seedWork({
        title: 'Série Principal',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }, { label: 'Cap. 3' }],
      });
      const { work: target } = await seedWork({
        title: 'Outra Série',
        files: [{ label: 'Cap. 1' }],
      });

      const router = await renderApp(`/obra/${source.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Série Principal' });

      await act(async () => {
        await latestFileListProps!.onSplit([sourceFiles[2]!.id]);
      });

      expect(router.state.location.pathname).toBe(`/obra/${source.id}`);
      expect(screen.getByText('Nova obra criada')).toBeInTheDocument();

      await act(async () => {
        await latestFileListProps!.onMove([sourceFiles[1]!.id], target);
      });

      expect(router.state.location.pathname).toBe(`/obra/${source.id}`);
      const movedToast = screen
        .getByText('Arquivos movidos para “Outra Série”')
        .closest('[role="status"]');
      expect(movedToast).not.toBeNull();
      fireEvent.click(within(movedToast as HTMLElement).getByRole('button', { name: 'Abrir' }));

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/obra/${target.id}`);
      });
    });

    it('updates CTA via onMarkRead / onMarkUnread, supports undo and retries failures', async () => {
      const { work, files } = await seedWork({
        title: 'Obra de Progresso',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }],
      });

      await progressRepo.recordReadingSession({
        workFileId: files[0]!.id,
        locator: { type: 'cbz', pageIndex: 9, total: 24 },
        fraction: 10 / 24,
        reachedEnd: false,
      });

      await renderApp(`/obra/${work.id}`);
      await screen.findByRole('link', { name: 'Continuar · Cap. 1' });

      await act(async () => {
        await latestFileListProps!.onMarkRead([files[0]!.id]);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.filesMarkedRead(1))).toBeInTheDocument();
      expect(await screen.findByRole('link', { name: 'Continuar · Cap. 2' })).toBeInTheDocument();

      // Undo restores the exact previous page (pageIndex: 9).
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));
      await waitFor(async () => {
        const restored = await progressRepo.getByWorkFileId(files[0]!.id);
        expect(restored?.completed).toBe(false);
        expect(restored?.locator).toEqual({ type: 'cbz', pageIndex: 9, total: 24 });
      });
      expect(await screen.findByRole('link', { name: 'Continuar · Cap. 1' })).toBeInTheDocument();

      // Bulk mark read + mark unread
      await act(async () => {
        await latestFileListProps!.onMarkRead([files[0]!.id, files[1]!.id]);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.filesMarkedRead(2))).toBeInTheDocument();
      expect(await screen.findByRole('link', { name: 'Ler novamente' })).toBeInTheDocument();

      await act(async () => {
        await latestFileListProps!.onMarkUnread([files[0]!.id, files[1]!.id]);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.filesMarkedUnread(2))).toBeInTheDocument();
      expect(await screen.findByRole('link', { name: 'Começar a ler' })).toBeInTheDocument();

      // Reject markRead with QuotaExceededError -> error toast with noSpace + retry succeeds
      const quotaError = Object.assign(new Error('wrapper'), {
        inner: Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
      });
      const markSpy = vi.spyOn(progressRepo, 'markRead').mockRejectedValueOnce(quotaError);
      await act(async () => {
        await expect(latestFileListProps!.onMarkRead([files[0]!.id])).resolves.toBe(false);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.markFailed)).toBeInTheDocument();
      expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      expect(await screen.findByText(FEEDBACK_LABELS.filesMarkedRead(1))).toBeInTheDocument();
      expect(markSpy).toHaveBeenCalledTimes(2);
    });

    it('keeps mark undo and retry working after navigating away, including failed undo retry', async () => {
      const { work, files } = await seedWork({
        title: 'Obra Navegada',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }],
      });

      const router = await renderApp(`/obra/${work.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Obra Navegada' });

      vi.spyOn(progressRepo, 'markRead').mockRejectedValueOnce(new Error('tx failed'));
      await act(async () => {
        await latestFileListProps!.onMarkRead([files[0]!.id, files[1]!.id]);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.markFailed)).toBeInTheDocument();

      await act(async () => {
        await router.navigate('/');
      });
      await screen.findByRole('heading', { level: 1, name: 'Biblioteca' });

      // Retry after leaving the work page
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      expect(await screen.findByText(FEEDBACK_LABELS.filesMarkedRead(2))).toBeInTheDocument();
      expect((await progressRepo.getByWorkFileId(files[0]!.id))?.completed).toBe(true);
      expect((await progressRepo.getByWorkFileId(files[1]!.id))?.completed).toBe(true);

      // Fail undo once, then retry undo after unmount
      const undoSpy = vi
        .spyOn(progressRepo, 'undoMark')
        .mockRejectedValueOnce(new Error('tx failed'));
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));
      expect(await screen.findByText(FEEDBACK_LABELS.undoFailed)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      await waitFor(async () => {
        expect((await progressRepo.getByWorkFileId(files[0]!.id))?.completed).toBe(false);
        expect((await progressRepo.getByWorkFileId(files[1]!.id))?.completed).toBe(false);
      });
      expect(screen.queryByText(FEEDBACK_LABELS.undoFailed)).not.toBeInTheDocument();
      expect(undoSpy).toHaveBeenCalledTimes(2);
    });

    it('shows retryable errors for partial delete, partial move, and split failures', async () => {
      const { work: source, files: sourceFiles } = await seedWork({
        title: 'Série Erros',
        files: [{ label: 'Cap. 1' }, { label: 'Cap. 2' }, { label: 'Cap. 3' }],
      });
      const { work: target } = await seedWork({
        title: 'Série Alvo',
        files: [{ label: 'Cap. 1' }],
      });

      await renderApp(`/obra/${source.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Série Erros' });

      // Partial delete failure + retry
      const deleteSpy = vi
        .spyOn(workRepo, 'softDeleteFiles')
        .mockRejectedValueOnce(new Error('tx failed'));
      await act(async () => {
        await expect(latestFileListProps!.onDelete([sourceFiles[2]!.id])).resolves.toBe(false);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.deleteFilesFailed)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      await waitFor(async () => {
        expect((await loadWorkDetails(source.id))?.files).toHaveLength(2);
      });
      expect(screen.queryByText(FEEDBACK_LABELS.deleteFilesFailed)).not.toBeInTheDocument();
      expect(deleteSpy).toHaveBeenCalledTimes(2);

      // Partial move failure + retry
      const moveSpy = vi
        .spyOn(workRepo, 'moveFilesToWork')
        .mockRejectedValueOnce(new Error('tx failed'));
      await act(async () => {
        await expect(latestFileListProps!.onMove([sourceFiles[1]!.id], target)).resolves.toBe(
          false,
        );
      });
      expect(await screen.findByText(FEEDBACK_LABELS.moveFilesFailed)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      expect(await screen.findByText(WORK_LABELS.filesMoved('Série Alvo'))).toBeInTheDocument();
      expect(screen.queryByText(FEEDBACK_LABELS.moveFilesFailed)).not.toBeInTheDocument();
      expect(moveSpy).toHaveBeenCalledTimes(2);

      // Seed one more file so split is valid, then fail split + retry
      const extraFile = await workFileRepo.create({
        workId: source.id,
        fileName: 'extra.cbz',
        format: 'cbz',
        originalFormat: 'cbz',
        sizeBytes: 512,
        sourceSha256: nextHash(),
        sha256: nextHash(),
        storageKey: `files/${source.id}-extra.cbz`,
        coverKey: null,
        label: 'Cap. 4',
        title: null,
        number: 4,
        volume: null,
        sortIndex: 4,
        pageCount: 12,
        importedAt: new Date(2026, 0, 5).toISOString(),
      });

      const splitSpy = vi
        .spyOn(workRepo, 'splitFilesToNewWork')
        .mockRejectedValueOnce(new Error('tx failed'));
      await act(async () => {
        await expect(latestFileListProps!.onSplit([extraFile.id])).resolves.toBe(false);
      });
      expect(await screen.findByText(FEEDBACK_LABELS.splitFilesFailed)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      expect(await screen.findByText(WORK_LABELS.newWorkCreated)).toBeInTheDocument();
      expect(screen.queryByText(FEEDBACK_LABELS.splitFilesFailed)).not.toBeInTheDocument();
      expect(splitSpy).toHaveBeenCalledTimes(2);
    });
  });
});

describe('SynopsisCard', () => {
  it('renders nothing when description is null or blank', () => {
    const { container, rerender } = render(<SynopsisCard description={null} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<SynopsisCard description="   " />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the toggle button only when text overflows and toggles aria-expanded', async () => {
    const scrollGetter = vi
      .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockReturnValue(240);
    const clientGetter = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(96);

    render(
      <SynopsisCard description="Uma sinopse longa o suficiente para ultrapassar quatro linhas." />,
    );

    const toggle = await screen.findByRole('button', { name: 'Mostrar mais' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('Mostrar menos');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('Mostrar mais');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    scrollGetter.mockReturnValue(48);
    clientGetter.mockReturnValue(48);
    fireEvent(window, new Event('resize'));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Mostrar mais' })).not.toBeInTheDocument();
    });
  });
});

describe('WorkDetailsCard', () => {
  const baseWork: Work = {
    id: '01950000-0000-7000-8000-000000000001',
    ownerId: null,
    title: 'Crônicas da Neblina',
    sortTitle: 'cronicas da neblina',
    seriesKey: null,
    kind: 'manga',
    authors: ['Lucas Andrade'],
    description: null,
    genres: ['Fantasia', 'Mistério'],
    year: 2025,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  };

  const baseFiles: WorkFile[] = [
    {
      id: '01950000-0000-7000-8000-000000000010',
      ownerId: null,
      workId: baseWork.id,
      fileName: 'cap-1.cbz',
      format: 'cbz',
      originalFormat: 'cbz',
      sizeBytes: 1024 * 1024 * 10,
      sourceSha256: 'a'.repeat(64),
      sha256: 'a'.repeat(64),
      storageKey: 'files/1.cbz',
      coverKey: null,
      label: 'Cap. 1',
      title: null,
      number: 1,
      volume: null,
      sortIndex: 1,
      pageCount: 20,
      importedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
    },
    {
      id: '01950000-0000-7000-8000-000000000011',
      ownerId: null,
      workId: baseWork.id,
      fileName: 'cap-2.cbz',
      format: 'cbz',
      originalFormat: 'cbz',
      sizeBytes: Math.round(1024 * 1024 * 2.4),
      sourceSha256: 'b'.repeat(64),
      sha256: 'b'.repeat(64),
      storageKey: 'files/2.cbz',
      coverKey: null,
      label: 'Cap. 2',
      title: null,
      number: 2,
      volume: null,
      sortIndex: 2,
      pageCount: 20,
      importedAt: '2026-01-02T00:00:00.000Z',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      deletedAt: null,
    },
  ];

  it('renders singular Autor, genres, file count, formatted total size and never shows file extensions', () => {
    render(<WorkDetailsCard work={baseWork} files={baseFiles} />);

    expect(screen.getByText('Tipo')).toBeInTheDocument();
    expect(screen.getByText('Mangá')).toBeInTheDocument();
    expect(screen.getByText('Autor')).toBeInTheDocument();
    expect(screen.getByText('Lucas Andrade')).toBeInTheDocument();
    expect(screen.getByText('Ano')).toBeInTheDocument();
    expect(screen.getByText('2025')).toBeInTheDocument();
    expect(screen.getByText('Gêneros')).toBeInTheDocument();
    expect(screen.getByText('Fantasia')).toBeInTheDocument();
    expect(screen.getByText('Mistério')).toBeInTheDocument();
    expect(screen.getByText('Arquivos')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Tamanho total')).toBeInTheDocument();
    expect(screen.getByText('12,4 MB')).toBeInTheDocument();
    expect(screen.queryByText(/\.cbz/i)).not.toBeInTheDocument();
  });

  it('uses plural Autores for multiple authors and omits empty optional rows', () => {
    const { rerender } = render(
      <WorkDetailsCard
        work={{ ...baseWork, authors: ['Lucas Andrade', 'Marina Costa'] }}
        files={baseFiles}
      />,
    );

    expect(screen.getByText('Autores')).toBeInTheDocument();
    expect(screen.getByText('Lucas Andrade, Marina Costa')).toBeInTheDocument();

    rerender(
      <WorkDetailsCard
        work={{ ...baseWork, authors: [], year: null, genres: [] }}
        files={baseFiles}
      />,
    );

    expect(screen.queryByText('Autor')).not.toBeInTheDocument();
    expect(screen.queryByText('Autores')).not.toBeInTheDocument();
    expect(screen.queryByText('Ano')).not.toBeInTheDocument();
    expect(screen.queryByText('Gêneros')).not.toBeInTheDocument();
  });
});
