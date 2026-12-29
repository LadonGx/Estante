import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StrictMode } from 'react';
import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields, type AppSettings, type Work } from '@estante/shared';
import { SHEET_QUERY } from '../../app/use-media-query';
import { METADATA_LABELS } from '../../constants/labels';
import { ToastProvider } from '../../ui';
import type { MetadataSearchResult } from './anilist-client';
import type { MetadataCandidate } from './anilist-mapping';
import { MetadataDialog, type MetadataDialogProps } from './metadata-dialog';

const { searchMetadataMock, getRetryUntilMock, applyMetadataMock, useAppSettingsMock } = vi.hoisted(
  () => ({
    searchMetadataMock:
      vi.fn<(term: string, options?: { signal?: AbortSignal }) => Promise<MetadataSearchResult>>(),
    getRetryUntilMock: vi.fn<() => number | null>(() => null),
    applyMetadataMock: vi.fn<() => Promise<boolean>>(),
    useAppSettingsMock: vi.fn<() => AppSettings | null | undefined>(),
  }),
);

vi.mock('./anilist-client', () => ({
  searchMetadata: searchMetadataMock,
  getRetryUntil: getRetryUntilMock,
}));

vi.mock('./apply-metadata', () => ({
  applyMetadataWithFeedback: applyMetadataMock,
}));

vi.mock('../../data/repos/app-settings-repo', () => ({
  useAppSettings: useAppSettingsMock,
  resetAppSettingsCacheForTests: vi.fn(),
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: '01950000-0000-7000-8000-000000000001',
    title: 'Valkíria de Ferro #03',
    sortTitle: 'valkiria de ferro 03',
    seriesKey: 'valkiria de ferro',
    kind: 'manga',
    coverKey: null,
    description: null,
    authors: [],
    genres: [],
    year: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    createdAt: '2026-12-16T12:00:00.000Z',
    updatedAt: '2026-12-16T12:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

function makeSettings(metadataLanguage: AppSettings['metadataLanguage'] = 'pt-BR'): AppSettings {
  return {
    id: '01950000-0000-7000-8000-000000000099',
    theme: 'matte',
    sidebar: false,
    gridDensity: 'comfortable',
    librarySort: 'title',
    showContinueReading: true,
    organizeByFileName: true,
    progressBar: 'bottom',
    defaultComicKind: 'comic',
    metadataLanguage,
    createdAt: '2026-12-16T12:00:00.000Z',
    updatedAt: '2026-12-16T12:00:00.000Z',
    deletedAt: null,
    ownerId: null,
  };
}

function makeCandidate(overrides: Partial<MetadataCandidate> = {}): MetadataCandidate {
  return {
    anilistId: 900001,
    malId: 800001,
    title: 'Valkíria de Ferro',
    altTitles: ['Valkíria de Ferro', 'Tetsu no Valkyrie'],
    authors: ['Renato Sato'],
    year: 2024,
    status: 'ongoing',
    genres: ['Action', 'Sci-Fi'],
    themes: ['Mecha'],
    description: 'In a desert of mechanical sentinels, a drifter finds the last machine.',
    coverUrl: 'https://s4.anilist.co/file/invented/valkiria.jpg',
    ...overrides,
  };
}

interface MediaController {
  setSheet: (matches: boolean) => void;
}

function stubMediaQuery(initialSheet = false): MediaController {
  let sheetMatches = initialSheet;
  const listeners = new Set<() => void>();

  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches(): boolean {
      return query === SHEET_QUERY ? sheetMatches : false;
    },
    media: query,
    addEventListener: (_event: string, listener: () => void) => {
      if (query === SHEET_QUERY) listeners.add(listener);
    },
    removeEventListener: (_event: string, listener: () => void) => {
      if (query === SHEET_QUERY) listeners.delete(listener);
    },
  }));

  return {
    setSheet(matches: boolean) {
      sheetMatches = matches;
      act(() => {
        for (const listener of [...listeners]) {
          listener();
        }
      });
    },
  };
}

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

function renderDialog(
  props: Partial<MetadataDialogProps> = {},
  options: { strict?: boolean } = {},
) {
  const fullProps: MetadataDialogProps = {
    open: true,
    work: makeWork(),
    onClose: vi.fn(),
    onFillByHand: vi.fn(),
    ...props,
  };

  const wrap = (node: ReactElement): ReactElement =>
    options.strict ? (
      <StrictMode>
        <ToastProvider>{node}</ToastProvider>
      </StrictMode>
    ) : (
      <ToastProvider>{node}</ToastProvider>
    );

  const utils = render(wrap(<MetadataDialog {...fullProps} />));
  return {
    ...utils,
    props: fullProps,
    rerenderDialog(next: Partial<MetadataDialogProps>) {
      const merged = { ...fullProps, ...next };
      utils.rerender(wrap(<MetadataDialog {...merged} />));
      return merged;
    },
  };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  searchMetadataMock.mockReset();
  getRetryUntilMock.mockReset();
  getRetryUntilMock.mockReturnValue(null);
  applyMetadataMock.mockReset();
  applyMetadataMock.mockResolvedValue(true);
  useAppSettingsMock.mockReset();
  useAppSettingsMock.mockReturnValue(makeSettings('pt-BR'));
  stubMediaQuery(false);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('MetadataDialog: states and rendering', () => {
  it('shows 3 candidate skeletons while searching, disables apply, and announces once', () => {
    searchMetadataMock.mockReturnValue(new Promise(() => {}));
    renderDialog();

    const dialog = screen.getByRole('dialog', { name: METADATA_LABELS.title });
    const busyRegion = dialog.querySelector('[aria-busy="true"]');
    expect(busyRegion).not.toBeNull();
    expect(busyRegion?.children).toHaveLength(3);

    expect(screen.getByRole('button', { name: METADATA_LABELS.apply })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(METADATA_LABELS.searching);
  });

  it('shows results as native radios with the first selected, supports arrow keys, and formats authors/year', async () => {
    const candidates = [
      makeCandidate({
        anilistId: 1,
        title: 'Valkíria de Ferro',
        authors: ['Renato Sato'],
        year: 2024,
      }),
      makeCandidate({
        anilistId: 2,
        title: 'Horizonte de Cobre',
        authors: ['M. Farrow', 'A. Lima'],
        year: null,
        description: null,
        coverUrl: null,
      }),
      makeCandidate({
        anilistId: 3,
        title: 'Cartas do Mar Interior',
        authors: [],
        year: 2019,
        description: 'Letters crossing the inland sea.',
      }),
    ];
    searchMetadataMock.mockResolvedValue({ status: 'ok', candidates });

    renderDialog();

    const group = await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toBeChecked();
    expect(radios[1]).not.toBeChecked();
    expect(screen.getByRole('button', { name: METADATA_LABELS.apply })).toBeEnabled();

    expect(screen.getByText('Renato Sato, 2024')).toBeInTheDocument();
    expect(screen.getByText('M. Farrow, A. Lima')).toBeInTheDocument();
    expect(screen.getByText('2019')).toBeInTheDocument();

    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: 'ArrowDown' });
    expect(radios[1]).toBeChecked();
    expect(radios[1]).toHaveFocus();

    fireEvent.keyDown(radios[1]!, { key: 'ArrowUp' });
    expect(radios[0]).toBeChecked();
    expect(radios[0]).toHaveFocus();
  });

  it('renders empty state with Buscar de novo (using current field) and Preencher à mão', async () => {
    const onFillByHand = vi.fn();
    searchMetadataMock
      .mockResolvedValueOnce({ status: 'ok', candidates: [] })
      .mockResolvedValueOnce({ status: 'ok', candidates: [makeCandidate()] });

    renderDialog({ onFillByHand });

    expect(
      await screen.findByRole('heading', { name: METADATA_LABELS.emptyTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(METADATA_LABELS.emptyHint)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: METADATA_LABELS.apply })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: METADATA_LABELS.fillByHand }));
    expect(onFillByHand).toHaveBeenCalledTimes(1);

    const searchInput = screen.getByRole('searchbox', { name: METADATA_LABELS.searchField });
    fireEvent.change(searchInput, { target: { value: 'Crônicas da Neblina' } });
    fireEvent.click(screen.getByRole('button', { name: METADATA_LABELS.searchAgain }));

    expect(searchMetadataMock).toHaveBeenCalledTimes(2);
    expect(searchMetadataMock).toHaveBeenLastCalledWith('Crônicas da Neblina', {
      signal: expect.any(AbortSignal),
    });
    expect(
      await screen.findByRole('radiogroup', { name: METADATA_LABELS.results }),
    ).toBeInTheDocument();
  });

  it('renders failed state with IconWifiOff and retries while keeping focus inside the dialog', async () => {
    searchMetadataMock
      .mockResolvedValueOnce({ status: 'failed' })
      .mockResolvedValueOnce({ status: 'failed' });

    renderDialog();

    expect(
      await screen.findByRole('heading', { name: METADATA_LABELS.failedTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(METADATA_LABELS.failedHint)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: METADATA_LABELS.apply })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog').querySelector('svg path[d="M4 4l16 16"]')).not.toBeNull();

    const retryButton = screen.getByRole('button', { name: METADATA_LABELS.retry });
    retryButton.focus();
    fireEvent.click(retryButton);

    expect(
      await screen.findByRole('heading', { name: METADATA_LABELS.failedTitle }),
    ).toBeInTheDocument();
    expect(searchMetadataMock).toHaveBeenCalledTimes(2);
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('handles 429 countdown, disables retry and search submit until end, announces only at start and end, and sends nothing on its own', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-28T12:00:00.000Z').getTime();
    vi.setSystemTime(now);

    const retryUntil = now + 3_000;
    searchMetadataMock.mockResolvedValueOnce({ status: 'rate-limited', retryUntil });

    renderDialog();

    await act(async () => {
      await Promise.resolve();
    });

    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimited(3) }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: METADATA_LABELS.apply })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(METADATA_LABELS.rateLimited(3));

    const retryButton = screen.getByRole('button', { name: METADATA_LABELS.retry });
    const submitButton = screen.getByRole('button', { name: METADATA_LABELS.search });
    expect(retryButton).toBeDisabled();
    expect(submitButton).toBeDisabled();

    // Submitting via Enter while rate-limited sends nothing.
    fireEvent.submit(screen.getByRole('search'));
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);

    // Ticks down visually without re-announcing every second.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimited(2) }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(METADATA_LABELS.rateLimited(3));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimited(1) }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(METADATA_LABELS.rateLimited(3));

    // When the wait ends, button and search re-enable, rateLimitOver is announced once, and no request is sent.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimitOver }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(METADATA_LABELS.rateLimitOver);
    expect(retryButton).toBeEnabled();
    expect(submitButton).toBeEnabled();
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);

    // Extra time passing still sends nothing automatically.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);
  });

  it('opens directly in 429 state without sending a request when a wait is active on the same or another work', () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-28T12:00:00.000Z').getTime();
    vi.setSystemTime(now);
    getRetryUntilMock.mockReturnValue(now + 25_000);

    const { rerenderDialog } = renderDialog({ work: makeWork({ id: 'w1', title: 'Neblina' }) });

    expect(searchMetadataMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimited(25) }),
    ).toBeInTheDocument();

    rerenderDialog({ open: false });
    rerenderDialog({
      open: true,
      work: makeWork({ id: 'w2', title: 'Horizonte de Cobre' }),
    });

    expect(searchMetadataMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimited(25) }),
    ).toBeInTheDocument();
  });

  it('sends nothing by itself when the wait ends while the dialog opens, and frees the button', async () => {
    vi.useFakeTimers();
    const now = Date.now();
    // Still waiting when it renders, over when the effects run.
    getRetryUntilMock.mockReturnValueOnce(now + 2).mockReturnValue(null);

    renderDialog();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(searchMetadataMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: METADATA_LABELS.rateLimitOver }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: METADATA_LABELS.retry })).toBeEnabled();
  });

  it('keeps the focus in the dialog while a retry is searching', async () => {
    searchMetadataMock
      .mockResolvedValueOnce({ status: 'failed' })
      .mockReturnValueOnce(deferred<MetadataSearchResult>().promise);
    renderDialog();

    const retryButton = await screen.findByRole('button', { name: METADATA_LABELS.retry });
    retryButton.focus();
    fireEvent.click(retryButton);

    expect(searchMetadataMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('shows comicNotice before results in every state for comic works and hides it for manga', async () => {
    const first = deferred<MetadataSearchResult>();
    searchMetadataMock.mockReturnValueOnce(first.promise);

    const { rerenderDialog } = renderDialog({ work: makeWork({ kind: 'comic' }) });
    expect(screen.getByText(METADATA_LABELS.comicNotice)).toBeInTheDocument();

    await act(async () => {
      first.resolve({ status: 'ok', candidates: [makeCandidate()] });
    });
    expect(screen.getByText(METADATA_LABELS.comicNotice)).toBeInTheDocument();

    searchMetadataMock.mockResolvedValueOnce({ status: 'ok', candidates: [] });
    fireEvent.submit(screen.getByRole('search'));
    expect(
      await screen.findByRole('heading', { name: METADATA_LABELS.emptyTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(METADATA_LABELS.comicNotice)).toBeInTheDocument();

    searchMetadataMock.mockResolvedValueOnce({ status: 'failed' });
    fireEvent.submit(screen.getByRole('search'));
    expect(
      await screen.findByRole('heading', { name: METADATA_LABELS.failedTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(METADATA_LABELS.comicNotice)).toBeInTheDocument();

    rerenderDialog({ work: makeWork({ kind: 'manga' }) });
    expect(screen.queryByText(METADATA_LABELS.comicNotice)).not.toBeInTheDocument();
  });
});

describe('MetadataDialog: requests, StrictMode, abort, and late answers', () => {
  it('makes one request on open (cleaning the title), none while typing/re-rendering/work updates, and one per submit', async () => {
    searchMetadataMock.mockResolvedValue({ status: 'ok', candidates: [makeCandidate()] });

    const { rerenderDialog } = renderDialog({
      work: makeWork({ title: 'Crônicas da Neblina #03' }),
    });

    const input = screen.getByRole('searchbox', { name: METADATA_LABELS.searchField });
    expect(input).toHaveValue('Crônicas da Neblina');
    expect(input).toHaveAttribute('enterkeyhint', 'search');
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);
    expect(searchMetadataMock).toHaveBeenCalledWith('Crônicas da Neblina', {
      signal: expect.any(AbortSignal),
    });

    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });

    // Typing sends nothing.
    fireEvent.change(input, { target: { value: 'Horizonte' } });
    fireEvent.change(input, { target: { value: 'Horizonte de Cobre' } });
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);

    // Re-rendering or updating work data while open sends nothing and keeps typed text.
    rerenderDialog({
      work: makeWork({ title: 'Outro Título', description: 'Atualizada' }),
    });
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('Horizonte de Cobre');

    // Submitting via button sends 1 request.
    fireEvent.click(screen.getByRole('button', { name: METADATA_LABELS.search }));
    expect(searchMetadataMock).toHaveBeenCalledTimes(2);
    expect(searchMetadataMock).toHaveBeenLastCalledWith('Horizonte de Cobre', {
      signal: expect.any(AbortSignal),
    });

    // Blank field does not search and moves focus to the search input.
    fireEvent.change(input, { target: { value: '   ' } });
    const submitButton = screen.getByRole('button', { name: METADATA_LABELS.search });
    submitButton.focus();
    fireEvent.submit(screen.getByRole('search'));
    expect(searchMetadataMock).toHaveBeenCalledTimes(2);
    expect(input).toHaveFocus();

    // Reopening sends 1 request, and opening on another work sends 1 request with its title.
    rerenderDialog({ open: false });
    rerenderDialog({ open: true, work: makeWork({ title: 'Crônicas da Neblina #03' }) });
    expect(searchMetadataMock).toHaveBeenCalledTimes(3);

    rerenderDialog({ open: false });
    rerenderDialog({
      open: true,
      work: makeWork({ id: '01950000-0000-7000-8000-000000000002', title: 'Cartas do Mar #01' }),
    });
    expect(searchMetadataMock).toHaveBeenCalledTimes(4);
    expect(searchMetadataMock).toHaveBeenLastCalledWith('Cartas do Mar', {
      signal: expect.any(AbortSignal),
    });
  });

  it('still makes only one request under React StrictMode', async () => {
    searchMetadataMock.mockResolvedValue({ status: 'ok', candidates: [makeCandidate()] });

    renderDialog({}, { strict: true });
    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });

    expect(searchMetadataMock).toHaveBeenCalledTimes(1);
  });

  it('aborts the previous request on a new search, clears selection, and ignores late answers', async () => {
    const first = deferred<MetadataSearchResult>();
    const second = deferred<MetadataSearchResult>();
    const signals: AbortSignal[] = [];

    searchMetadataMock
      .mockImplementationOnce((_term, options) => {
        if (options?.signal) signals.push(options.signal);
        return first.promise;
      })
      .mockImplementationOnce((_term, options) => {
        if (options?.signal) signals.push(options.signal);
        return second.promise;
      });

    renderDialog();
    const input = screen.getByRole('searchbox', { name: METADATA_LABELS.searchField });
    fireEvent.change(input, { target: { value: 'Horizonte de Cobre' } });
    fireEvent.submit(screen.getByRole('search'));

    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(screen.getByRole('button', { name: METADATA_LABELS.apply })).toBeDisabled();

    // Newer search resolves first.
    await act(async () => {
      second.resolve({
        status: 'ok',
        candidates: [makeCandidate({ anilistId: 2, title: 'Horizonte de Cobre' })],
      });
    });
    expect(await screen.findByText('Horizonte de Cobre')).toBeInTheDocument();

    // Older search resolves late (even if it ignored signal) and must not replace newer results.
    await act(async () => {
      first.resolve({
        status: 'ok',
        candidates: [makeCandidate({ anilistId: 1, title: 'Resposta Atrasada' })],
      });
    });
    expect(screen.getByText('Horizonte de Cobre')).toBeInTheDocument();
    expect(screen.queryByText('Resposta Atrasada')).not.toBeInTheDocument();
  });

  it('aborts in-flight requests on close and on unmount', async () => {
    const signals: AbortSignal[] = [];
    searchMetadataMock.mockImplementation((_term, options) => {
      if (options?.signal) signals.push(options.signal);
      return new Promise(() => {});
    });

    const { rerenderDialog, unmount } = renderDialog();
    expect(signals[0]?.aborted).toBe(false);

    rerenderDialog({ open: false });
    expect(signals[0]?.aborted).toBe(true);

    rerenderDialog({ open: true });
    expect(signals[1]?.aborted).toBe(false);

    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(signals[1]?.aborted).toBe(true);
  });
});

describe('MetadataDialog: covers, languages, and plain text safety', () => {
  it('sets crossOrigin and referrerPolicy before src on every AniList cover and falls back to placeholder on error or missing cover', async () => {
    const coverUrl = 'https://s4.anilist.co/file/invented/valkiria.jpg';
    searchMetadataMock.mockResolvedValue({
      status: 'ok',
      candidates: [
        makeCandidate({ anilistId: 1, title: 'Com Capa', coverUrl }),
        makeCandidate({ anilistId: 2, title: 'Sem Capa', coverUrl: null }),
      ],
    });

    renderDialog();
    const group = await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    const images = group.querySelectorAll('img');
    expect(images).toHaveLength(1);
    const img = images[0]!;
    expect(img).toHaveAttribute('crossorigin', 'anonymous');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('src', coverUrl);

    // Check JSX attribute order in source so crossOrigin and referrerPolicy precede src.
    const resultsSource = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'metadata-dialog-results.tsx'),
      'utf8',
    );
    const imgMatch = resultsSource.match(/<img[\s\S]*?\/>/);
    expect(imgMatch).not.toBeNull();
    const imgJsx = imgMatch![0];
    expect(imgJsx.indexOf('crossOrigin="anonymous"')).toBeGreaterThan(-1);
    expect(imgJsx.indexOf('referrerPolicy="no-referrer"')).toBeGreaterThan(-1);
    expect(imgJsx.indexOf('crossOrigin="anonymous"')).toBeLessThan(imgJsx.indexOf('src='));
    expect(imgJsx.indexOf('referrerPolicy="no-referrer"')).toBeLessThan(imgJsx.indexOf('src='));

    // Error loading the image swaps to the quiet placeholder.
    fireEvent.error(img);
    expect(group.querySelectorAll('img')).toHaveLength(0);
  });

  it('shows Sinopse em inglês only in pt-BR and Sem sinopse in both pt-BR and en', async () => {
    const candidates = [
      makeCandidate({ anilistId: 1, title: 'Com Sinopse', description: 'English summary.' }),
      makeCandidate({ anilistId: 2, title: 'Sem Sinopse', description: null }),
    ];
    searchMetadataMock.mockResolvedValue({ status: 'ok', candidates });

    useAppSettingsMock.mockReturnValue(makeSettings('pt-BR'));
    const { rerenderDialog } = renderDialog();

    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    expect(screen.getByText(METADATA_LABELS.englishSynopsis)).toBeInTheDocument();
    expect(screen.getByText(METADATA_LABELS.noSynopsis)).toBeInTheDocument();

    useAppSettingsMock.mockReturnValue(makeSettings('en'));
    rerenderDialog({});
    expect(screen.queryByText(METADATA_LABELS.englishSynopsis)).not.toBeInTheDocument();
    expect(screen.getByText(METADATA_LABELS.noSynopsis)).toBeInTheDocument();
  });

  it('renders HTML and script tags in title and synopsis as harmless plain text', async () => {
    const evilTitle = '<script>window.__xss=1</script><b>Valkíria</b>';
    const evilDescription =
      '<img src=x onerror="window.__xss=2"><i>Sinopse</i> <script>bad()</script>';
    searchMetadataMock.mockResolvedValue({
      status: 'ok',
      candidates: [makeCandidate({ title: evilTitle, description: evilDescription })],
    });

    renderDialog();
    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });

    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('script')).toBeNull();
    expect(dialog.querySelector('b')).toBeNull();
    expect(dialog.querySelector('i')).toBeNull();
    expect(screen.getByText(evilTitle)).toBeInTheDocument();
    expect(screen.getByText(evilDescription)).toBeInTheDocument();
  });
});

describe('MetadataDialog: presentation lock, focus, and apply flow', () => {
  it('locks Dialog/Sheet on open even when SHEET_QUERY changes while open, keeping state and focus', async () => {
    const media = stubMediaQuery(false);
    searchMetadataMock.mockResolvedValue({
      status: 'ok',
      candidates: [
        makeCandidate({ anilistId: 1, title: 'Primeira Obra' }),
        makeCandidate({ anilistId: 2, title: 'Segunda Obra' }),
      ],
    });

    const { rerenderDialog } = renderDialog();
    const dialog = screen.getByRole('dialog', { name: METADATA_LABELS.title });
    expect(dialog.className).toMatch(/dialog/);

    const input = screen.getByRole('searchbox', { name: METADATA_LABELS.searchField });
    expect(input).toHaveFocus();

    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    fireEvent.click(screen.getByRole('radio', { name: 'Segunda Obra' }));
    fireEvent.change(input, { target: { value: 'Texto digitado' } });
    input.focus();

    // Media query flips to sheet (e.g. on-screen keyboard shrinks window): stays Dialog, nothing lost, no new request.
    media.setSheet(true);
    expect(screen.getByRole('dialog').className).toMatch(/dialog/);
    expect(input).toHaveValue('Texto digitado');
    expect(input).toHaveFocus();
    expect(screen.getByRole('radio', { name: 'Segunda Obra' })).toBeChecked();
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);

    // Reopening now uses Sheet and does not focus the search input (avoids popping the phone keyboard).
    rerenderDialog({ open: false });
    rerenderDialog({ open: true });
    const sheet = screen.getByRole('dialog', { name: METADATA_LABELS.title });
    expect(sheet.className).toMatch(/sheet/);
    expect(screen.getByRole('searchbox', { name: METADATA_LABELS.searchField })).not.toHaveFocus();
    expect(sheet).toHaveFocus();
  });

  it('resets the cover switch on open, disables it when candidate has no cover, and never applies on cancel/Esc/backdrop', async () => {
    const candidates = [
      makeCandidate({ anilistId: 1, title: 'Com Capa', coverUrl: 'https://s4.anilist.co/a.jpg' }),
      makeCandidate({ anilistId: 2, title: 'Sem Capa', coverUrl: null }),
    ];
    searchMetadataMock.mockResolvedValue({ status: 'ok', candidates });
    const onClose = vi.fn();

    const { rerenderDialog } = renderDialog({ onClose });
    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });

    const swapSwitch = screen.getByRole('switch', { name: METADATA_LABELS.swapCover });
    expect(swapSwitch).not.toBeChecked();
    expect(swapSwitch).toBeEnabled();

    fireEvent.click(swapSwitch);
    expect(swapSwitch).toBeChecked();

    // Picking a candidate without a cover disables the switch.
    fireEvent.click(screen.getByRole('radio', { name: 'Sem Capa' }));
    expect(swapSwitch).toBeDisabled();
    expect(swapSwitch).not.toBeChecked();

    // Cancelar, Esc and backdrop close without applying anything.
    fireEvent.click(screen.getByRole('button', { name: METADATA_LABELS.cancel }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(applyMetadataMock).not.toHaveBeenCalled();

    // Reopening starts with switch off again.
    rerenderDialog({ open: false });
    rerenderDialog({ open: true });
    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    expect(screen.getByRole('switch', { name: METADATA_LABELS.swapCover })).not.toBeChecked();
  });

  it('focuses the search field without requesting when submit, Buscar de novo, or Tentar de novo runs with a blank field', async () => {
    searchMetadataMock
      .mockResolvedValueOnce({ status: 'ok', candidates: [] })
      .mockResolvedValueOnce({ status: 'failed' });

    renderDialog();
    await screen.findByRole('heading', { name: METADATA_LABELS.emptyTitle });

    const input = screen.getByRole('searchbox', { name: METADATA_LABELS.searchField });
    fireEvent.change(input, { target: { value: '   ' } });

    const searchAgain = screen.getByRole('button', { name: METADATA_LABELS.searchAgain });
    searchAgain.focus();
    fireEvent.click(searchAgain);
    expect(input).toHaveFocus();
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);

    const submitButton = screen.getByRole('button', { name: METADATA_LABELS.search });
    submitButton.focus();
    fireEvent.submit(screen.getByRole('search'));
    expect(input).toHaveFocus();
    expect(searchMetadataMock).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: 'Horizonte' } });
    fireEvent.submit(screen.getByRole('search'));
    await screen.findByRole('heading', { name: METADATA_LABELS.failedTitle });
    expect(searchMetadataMock).toHaveBeenCalledTimes(2);

    fireEvent.change(input, { target: { value: '' } });
    const retryButton = screen.getByRole('button', { name: METADATA_LABELS.retry });
    retryButton.focus();
    fireEvent.click(retryButton);
    expect(input).toHaveFocus();
    expect(searchMetadataMock).toHaveBeenCalledTimes(2);
  });

  it('ignores the late end of an apply from an older opening so it neither closes nor unbusies a new opening', async () => {
    const firstCandidate = makeCandidate({ anilistId: 10, title: 'Primeira Obra' });
    const secondCandidate = makeCandidate({ anilistId: 20, title: 'Segunda Obra' });
    searchMetadataMock
      .mockResolvedValueOnce({ status: 'ok', candidates: [firstCandidate] })
      .mockResolvedValueOnce({ status: 'ok', candidates: [secondCandidate] });

    const firstApply = deferred<boolean>();
    const secondApply = deferred<boolean>();
    applyMetadataMock
      .mockReturnValueOnce(firstApply.promise)
      .mockReturnValueOnce(secondApply.promise);

    const onClose = vi.fn();
    const { rerenderDialog } = renderDialog({
      work: makeWork({ id: '01950000-0000-7000-8000-000000000010', title: 'Primeira Obra' }),
      onClose,
    });

    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    fireEvent.click(screen.getByRole('button', { name: METADATA_LABELS.apply }));
    expect(applyMetadataMock).toHaveBeenCalledTimes(1);

    // Page closes the dialog while apply #1 is still running (e.g. browser back) and opens it on another work.
    rerenderDialog({ open: false });
    rerenderDialog({
      open: true,
      work: makeWork({ id: '01950000-0000-7000-8000-000000000020', title: 'Segunda Obra' }),
    });

    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    const applyButton = screen.getByRole('button', { name: METADATA_LABELS.apply });
    fireEvent.click(applyButton);
    expect(applyButton).toHaveAttribute('aria-busy', 'true');
    expect(applyMetadataMock).toHaveBeenCalledTimes(2);

    // Apply #1 finishes late: must NOT close the newly opened dialog or clear busy on apply #2.
    await act(async () => {
      firstApply.resolve(true);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(applyButton).toHaveAttribute('aria-busy', 'true');

    // Only apply #2 finishing closes the current opening.
    await act(async () => {
      secondApply.resolve(true);
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('marks Usar estes dados busy while applying, blocks close and second clicks, closes on true and stays usable on false', async () => {
    const candidate = makeCandidate({ anilistId: 42, title: 'Valkíria de Ferro' });
    searchMetadataMock.mockResolvedValue({ status: 'ok', candidates: [candidate] });

    const firstApply = deferred<boolean>();
    const secondApply = deferred<boolean>();
    applyMetadataMock
      .mockReturnValueOnce(firstApply.promise)
      .mockReturnValueOnce(secondApply.promise);

    const onClose = vi.fn();
    const work = makeWork({ id: '01950000-0000-7000-8000-000000000077' });
    renderDialog({ work, onClose });

    await screen.findByRole('radiogroup', { name: METADATA_LABELS.results });
    fireEvent.click(screen.getByRole('switch', { name: METADATA_LABELS.swapCover }));

    const applyButton = screen.getByRole('button', { name: METADATA_LABELS.apply });
    fireEvent.click(applyButton);

    expect(applyButton).toHaveAttribute('aria-busy', 'true');
    expect(applyButton).not.toBeDisabled();
    expect(applyMetadataMock).toHaveBeenCalledTimes(1);
    expect(applyMetadataMock).toHaveBeenCalledWith({
      workId: work.id,
      candidate,
      swapCover: true,
      toast: expect.objectContaining({ show: expect.any(Function) }),
    });

    // Second click, Esc, backdrop, header close, and Cancelar are all ignored while applying.
    fireEvent.click(applyButton);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.click(screen.getByRole('button', { name: METADATA_LABELS.cancel }));
    expect(applyMetadataMock).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    // Resolving false leaves dialog open and usable.
    await act(async () => {
      firstApply.resolve(false);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(applyButton).not.toHaveAttribute('aria-busy', 'true');
    expect(applyButton).toBeEnabled();

    // Retrying and resolving true closes the dialog.
    fireEvent.click(applyButton);
    expect(applyMetadataMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      secondApply.resolve(true);
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
