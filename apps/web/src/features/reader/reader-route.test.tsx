import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readerPath, workPath } from '../../app/routes';
import { resetDbForTests } from '../../data/db';
import { readerSettingsRepo } from '../../data/repos';
import { createWorkWithFiles, workFileInput } from '../../data/repos/test-fixtures';
import { workFileRepo } from '../../data/repos/work-file-repo';
import { workRepo } from '../../data/repos/work-repo';
import { ReaderRoute, type ReaderEngineProps } from './reader-route';

// Controls the loading test only; every other test reads the real (fake-indexeddb) session.
const loading = vi.hoisted(() => ({ forced: false }));
const lifecycle = vi.hoisted(() => ({ log: [] as string[] }));

vi.mock('../../data/repos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/repos')>();
  return {
    ...actual,
    useReaderSession: (workFileId: string) => {
      const session = actual.useReaderSession(workFileId);
      return loading.forced ? undefined : session;
    },
  };
});

vi.mock('./visual/visual-reader', () => ({
  VisualReader: function VisualReaderDouble({ session }: ReaderEngineProps): ReactElement {
    const fileId = session.file.id;
    useEffect(() => {
      lifecycle.log.push(`mount:${fileId}`);
      return () => {
        lifecycle.log.push(`unmount:${fileId}`);
      };
    }, [fileId]);
    return <div data-testid="visual-reader" data-file-id={fileId} />;
  },
}));

vi.mock('./epub/epub-reader', () => ({
  EpubReader: function EpubReaderDouble({ session }: ReaderEngineProps): ReactElement {
    return <div data-testid="epub-reader" data-file-id={session.file.id} />;
  },
}));

const MISSING_ID = '0190a000-0000-7000-8000-000000000000';

function renderRoute(workFileId: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      { path: '/ler/:workFileId', element: <ReaderRoute /> },
      { path: '*', element: <p>Em outra tela</p> },
    ],
    { initialEntries: [readerPath(workFileId)] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(async () => {
  loading.forced = false;
  lifecycle.log.length = 0;
  await resetDbForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ReaderRoute loading', () => {
  it('shows a quiet busy stage without text or spinner, then the text after ~300 ms', async () => {
    loading.forced = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { container } = render(
      <RouterProvider
        router={createMemoryRouter([{ path: '/ler/:workFileId', element: <ReaderRoute /> }], {
          initialEntries: [readerPath(MISSING_ID)],
        })}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    const stage = container.querySelector('[aria-busy="true"]');
    expect(stage).not.toBeNull();
    expect(stage).toBeEmptyDOMElement();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.queryByText('Carregando…')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('Carregando…')).toBeInTheDocument();
  });

  it('starts busy on the first render, before the session is read', () => {
    const { container } = render(
      <RouterProvider
        router={createMemoryRouter([{ path: '/ler/:workFileId', element: <ReaderRoute /> }], {
          initialEntries: [readerPath(MISSING_ID)],
        })}
      />,
    );
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe('ReaderRoute not found', () => {
  it('shows the not-found state with a link back to the library for an unknown file', async () => {
    renderRoute(MISSING_ID);

    expect(
      await screen.findByRole('heading', { name: 'Arquivo não encontrado ou removido' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a Biblioteca' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('shows it for a soft-deleted file', async () => {
    const { files } = await createWorkWithFiles(2);
    await workRepo.softDeleteFiles([files[0]!.id]);

    renderRoute(files[0]!.id);

    expect(
      await screen.findByRole('heading', { name: 'Arquivo não encontrado ou removido' }),
    ).toBeInTheDocument();
  });
});

describe('ReaderRoute dispatch', () => {
  it('renders the visual reader for a cbz file', async () => {
    const { files } = await createWorkWithFiles(1);

    renderRoute(files[0]!.id);

    const reader = await screen.findByTestId('visual-reader');
    expect(reader).toHaveAttribute('data-file-id', files[0]!.id);
  });

  it('remounts the reader when the file id changes, cleaning up the old one first', async () => {
    const { files } = await createWorkWithFiles(2);
    const [fileA, fileB] = [files[0]!.id, files[1]!.id];
    const router = renderRoute(fileA);
    // Wait on the lifecycle log, not on the DOM: React flushes passive effects (the mock's
    // mount/unmount entries) after it commits the DOM, so the DOM can be ahead of the log.
    await waitFor(() => expect(lifecycle.log).toContain(`mount:${fileA}`));

    await act(async () => {
      await router.navigate(readerPath(fileB));
    });
    await waitFor(() => expect(lifecycle.log).toContain(`mount:${fileB}`));

    const { log } = lifecycle;
    // A mounted first, once; B mounted once; A was cleaned up before B mounted. Whether the
    // route shows a loading state in between (the live query emitting `undefined` for the new
    // id) is not part of the contract, so nothing else is asserted about the log's length.
    expect(log[0]).toBe(`mount:${fileA}`);
    expect(log.filter((entry) => entry === `mount:${fileA}`)).toHaveLength(1);
    expect(log.filter((entry) => entry === `mount:${fileB}`)).toHaveLength(1);
    expect(log.filter((entry) => entry === `unmount:${fileA}`)).toHaveLength(1);
    expect(log.indexOf(`unmount:${fileA}`)).toBeLessThan(log.indexOf(`mount:${fileB}`));
    expect(log).not.toContain(`unmount:${fileB}`);
    expect(screen.getByTestId('visual-reader')).toHaveAttribute('data-file-id', fileB);
  });

  it('keeps the same reader mounted when only the session data changes', async () => {
    const { work, files } = await createWorkWithFiles(1);
    renderRoute(files[0]!.id);
    await waitFor(() => expect(lifecycle.log).toContain(`mount:${files[0]!.id}`));

    const values = await readerSettingsRepo.getForWork(work.id);
    await act(async () => {
      await readerSettingsRepo.save(work.id, {
        ...values,
        visual: { ...values.visual, direction: 'rtl' },
      });
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('visual-reader')).toBeInTheDocument();
    expect(lifecycle.log).toEqual([`mount:${files[0]!.id}`]);
  });

  it('renders the EPUB reader for an epub file, keyed by the file', async () => {
    const { work } = await createWorkWithFiles(0);
    const file = await workFileRepo.create(
      workFileInput(work.id, { format: 'epub', fileName: 'book.epub', originalFormat: 'epub' }),
    );

    renderRoute(file.id);

    const reader = await screen.findByTestId('epub-reader');
    expect(reader).toHaveAttribute('data-file-id', file.id);
    expect(screen.queryByText('O leitor de EPUB ainda não está disponível.')).toBeNull();
  });

  it.each([['pdf', 'O leitor de PDF ainda não está disponível.']] as const)(
    'shows the "%s" placeholder with a link to the work',
    async (format, message) => {
      const { work } = await createWorkWithFiles(0);
      const file = await workFileRepo.create(
        workFileInput(work.id, { format, fileName: `book.${format}`, originalFormat: format }),
      );

      renderRoute(file.id);

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voltar para a obra' })).toHaveAttribute(
        'href',
        workPath(work.id),
      );
      expect(screen.queryByText('Arquivo não encontrado ou removido')).not.toBeInTheDocument();
      expect(screen.queryByTestId('visual-reader')).not.toBeInTheDocument();
    },
  );
});
