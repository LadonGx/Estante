import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readerPath } from '../../app/routes';
import { resetDbForTests } from '../../data/db';
import { readerSettingsRepo } from '../../data/repos';
import { createWorkWithFiles, workFileInput } from '../../data/repos/test-fixtures';
import { workFileRepo } from '../../data/repos/work-file-repo';
import { workRepo } from '../../data/repos/work-repo';
import { ReaderRoute, type ReaderEngineProps } from './reader-route';
import { useReaderShell } from './reader-shell';

// Controls the loading test only; every other test reads the real (fake-indexeddb) session.
const loading = vi.hoisted(() => ({ forced: false, release: () => {} }));
// The CBZ double reports nothing by itself: a test says when the document opened.
const lifecycle = vi.hoisted(() => ({
  log: [] as string[],
  settled: () => {},
  retry: () => {},
}));

vi.mock('../../data/repos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/repos')>();
  return {
    ...actual,
    useReaderSession: (workFileId: string) => {
      const session = actual.useReaderSession(workFileId);
      const [, rerender] = useState(0);
      // A slow database: the session is withheld until the test releases it.
      loading.release = () => {
        loading.forced = false;
        rerender((count) => count + 1);
      };
      return loading.forced ? undefined : session;
    },
  };
});

vi.mock('./visual/visual-reader', () => ({
  VisualReader: function VisualReaderDouble({ session }: ReaderEngineProps): ReactElement {
    const fileId = session.file.id;
    const shell = useReaderShell();
    lifecycle.settled = shell.settled;
    lifecycle.retry = shell.retry;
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

vi.mock('./pdf/pdf-reader', () => ({
  PdfReader: function PdfReaderDouble({ session }: ReaderEngineProps): ReactElement {
    return <div data-testid="pdf-reader" data-file-id={session.file.id} />;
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
  it('shows a quiet busy screen, then the "Abrindo" chip after 200 ms', async () => {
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

    const busy = container.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
    // Only the (still empty) status is there: no text, no spinner.
    expect(busy).toHaveTextContent('');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(199);
    });
    expect(busy?.querySelector('p')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(busy?.querySelector('p')).toHaveTextContent('Abrindo o arquivo');
    expect(screen.getByRole('status')).toHaveTextContent('Abrindo o arquivo');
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

/** Lets the live query deliver while `setTimeout` is faked. */
async function flushUntil(testId: string): Promise<HTMLElement> {
  for (let turn = 0; turn < 200 && !screen.queryByTestId(testId); turn += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      // Dexie schedules some of its work with timers; a millisecond at a time is far from 200.
      await vi.advanceTimersByTimeAsync(1);
    });
  }
  return screen.getByTestId(testId);
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

describe('ReaderRoute one wait (spec 12)', () => {
  async function openSlowly(): Promise<{ fileId: string; workId: string }> {
    const { work, files } = await createWorkWithFiles(1);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderRoute(files[0]!.id);
    await flushUntil('visual-reader');
    return { fileId: files[0]!.id, workId: work.id };
  }

  const overlay = () => screen.queryByTestId('reader-loading');
  const shape = () => screen.queryByTestId('page-shape');

  it('never draws a skeleton for an opening of 100 ms', async () => {
    await openSlowly();

    await advance(100);
    expect(shape()).toBeNull();
    await act(async () => lifecycle.settled());

    expect(overlay()).toBeNull();
    await advance(1000);
    expect(shape()).toBeNull();
  });

  it('shows the page shape, the label and the way back for an opening of 1 s', async () => {
    const { workId } = await openSlowly();

    await advance(200);
    expect(shape()).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Abrindo Cap. 1');
    expect(screen.getByRole('link', { name: /Voltar para a obra/ })).toHaveAttribute(
      'href',
      `/obra/${workId}`,
    );
    expect(screen.getByTestId('visual-reader').parentElement).toHaveAttribute('inert');

    await advance(800);
    await act(async () => lifecycle.settled());

    expect(overlay()).toBeNull();
    expect(screen.getByTestId('visual-reader').parentElement).not.toHaveAttribute('inert');
  });

  it('keeps a skeleton that appeared for 300 ms, and does not bring it back', async () => {
    await openSlowly();
    const first = overlay();

    await advance(250);
    await act(async () => lifecycle.settled());
    await advance(200);
    // The same screen as before the engine mounted: it did not leave and return.
    expect(overlay()).toBe(first);
    expect(shape()).not.toBeNull();

    await advance(100);
    expect(overlay()).toBeNull();
    await advance(1000);
    expect(overlay()).toBeNull();
  });

  /** The session arrives at 1050 ms, long after the chip served its minimum. */
  async function openWithSlowDatabase(): Promise<void> {
    const { files } = await createWorkWithFiles(1);
    loading.forced = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderRoute(files[0]!.id);
    await advance(200);
    await advance(850);
    expect(overlay()).not.toBeNull();
    expect(shape()).toBeNull();
    await act(async () => loading.release());
    await flushUntil('visual-reader');
  }

  it('keeps a shape that arrives late for 300 ms, even when the file is ready at once', async () => {
    await openWithSlowDatabase();
    // No second delay: the shape is there as soon as the session is.
    expect(shape()).not.toBeNull();

    await advance(22);
    await act(async () => lifecycle.settled());
    await advance(250);
    expect(shape()).not.toBeNull();
    expect(screen.getByTestId('visual-reader').parentElement).toHaveAttribute('inert');

    await advance(50);
    expect(overlay()).toBeNull();
  });

  it('adds nothing to a slow file whose session arrived late', async () => {
    await openWithSlowDatabase();

    await advance(1000);
    await act(async () => lifecycle.settled());

    expect(overlay()).toBeNull();
  });

  it('follows the reader background setting', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const values = await readerSettingsRepo.getForWork(work.id);
    await readerSettingsRepo.save(work.id, {
      ...values,
      visual: { ...values.visual, background: 'oled' },
    });

    renderRoute(files[0]!.id);
    await screen.findByTestId('visual-reader');

    expect(screen.getByTestId('reader-loading')).toHaveAttribute('data-background', 'oled');
  });

  it('mounts the reader again on "Tentar de novo"', async () => {
    const { fileId } = await openSlowly();
    await act(async () => lifecycle.settled());

    await act(async () => lifecycle.retry());

    expect(lifecycle.log).toEqual([`mount:${fileId}`, `unmount:${fileId}`, `mount:${fileId}`]);
    expect(overlay()).not.toBeNull();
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

  it('renders the PDF reader for a pdf file, keyed by the file', async () => {
    const { work } = await createWorkWithFiles(0);
    const file = await workFileRepo.create(
      workFileInput(work.id, { format: 'pdf', fileName: 'book.pdf', originalFormat: 'pdf' }),
    );

    renderRoute(file.id);

    const reader = await screen.findByTestId('pdf-reader');
    expect(reader).toHaveAttribute('data-file-id', file.id);
    expect(screen.queryByText('O leitor de PDF ainda não está disponível.')).toBeNull();
    expect(screen.queryByTestId('visual-reader')).not.toBeInTheDocument();
  });
});
