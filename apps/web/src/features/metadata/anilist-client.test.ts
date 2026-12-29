import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import empty from './__fixtures__/empty.json';
import graphqlError from './__fixtures__/graphql-error.json';
import malformed from './__fixtures__/malformed.json';
import partlyBroken from './__fixtures__/partly-broken.json';
import rateLimited from './__fixtures__/rate-limited.json';
import success from './__fixtures__/success.json';
import { getRetryUntil, resetMetadataClientForTests, searchMetadata } from './anilist-client';

const NOW = new Date('2026-01-01T12:00:00.000Z').getTime();

const fetchMock = vi.fn<typeof fetch>();

function answer(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), init);
}

function tooMany(retryAfter?: string): Response {
  const headers: Record<string, string> =
    retryAfter === undefined ? {} : { 'Retry-After': retryAfter };
  return answer(rateLimited, { status: 429, headers });
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** A request that only ends when its signal does, as `fetch` behaves. */
function hangingFetch(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(abortError()));
  });
}

/** Headers arrive, the body never ends until the signal does. */
function hangingBody(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const body = new ReadableStream({
    start(controller) {
      init?.signal?.addEventListener('abort', () => controller.error(abortError()));
    },
  });
  return Promise.resolve(new Response(body));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  resetMetadataClientForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('searchMetadata: the request', () => {
  it('asks AniList once, with the term as a variable', async () => {
    fetchMock.mockResolvedValue(answer(success));
    const term = 'Neblina") { id } #';

    await searchMetadata(`  ${term} `);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://graphql.anilist.co');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });

    const body = JSON.parse(String(init?.body)) as { query: string; variables: unknown };
    expect(Object.keys(body)).toEqual(['query', 'variables']);
    expect(body.variables).toEqual({ search: term });
    expect(body.query).not.toContain('Neblina');
    expect(body.query).toContain('Page(perPage: 3)');
    expect(body.query).toContain('media(search: $search, type: MANGA, isAdult: false)');
    for (const field of [
      'idMal',
      'title { romaji english native }',
      'staff { edges { role node { name { full } } } }',
      'startDate { year }',
      'status',
      'genres',
      'tags { name rank isAdult isGeneralSpoiler isMediaSpoiler }',
      'description',
      'coverImage { extraLarge large }',
      'siteUrl',
    ]) {
      expect(body.query).toContain(field);
    }
  });

  it.each(['', '   \n '])('makes none for the blank term %j', async (term) => {
    await expect(searchMetadata(term)).resolves.toEqual({ status: 'ok', candidates: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('searchMetadata: the answer', () => {
  it('gives the candidates in order', async () => {
    fetchMock.mockResolvedValue(answer(success));

    const result = await searchMetadata('Neblina');

    expect(result.status === 'ok' && result.candidates.map((item) => item.title)).toEqual([
      'Crônicas da Neblina',
      'Tetsu no Valkyrie',
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives an empty list when nothing was found', async () => {
    fetchMock.mockResolvedValue(answer(empty));

    await expect(searchMetadata('Neblina')).resolves.toEqual({ status: 'ok', candidates: [] });
  });

  it('keeps the good items of a partly broken answer', async () => {
    fetchMock.mockResolvedValue(answer(partlyBroken));

    const result = await searchMetadata('Horizonte');

    expect(result.status === 'ok' && result.candidates.map((item) => item.anilistId)).toEqual([
      900005,
    ]);
  });

  it('uses the data that came together with errors', async () => {
    fetchMock.mockResolvedValue(answer({ ...success, errors: graphqlError.errors }));

    const result = await searchMetadata('Neblina');

    expect(result.status === 'ok' && result.candidates).toHaveLength(2);
  });

  it.each([
    ['a GraphQL error', () => answer(graphqlError)],
    ['errors and an empty list', () => answer({ ...empty, errors: graphqlError.errors })],
    ['a shape it does not know', () => answer(malformed)],
    ['a body that is not an object', () => answer(null)],
    ['a body that is not JSON', () => new Response('<html>Neblina</html>')],
    ['only broken items', () => answer({ data: { Page: { media: [null, { id: 1 }] } } })],
    ['a server error', () => answer(success, { status: 500 })],
    ['a refused request', () => answer(graphqlError, { status: 400 })],
  ])('fails on %s', async (_case, response) => {
    fetchMock.mockResolvedValue(response());

    await expect(searchMetadata('Neblina')).resolves.toEqual({ status: 'failed' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getRetryUntil()).toBeNull();
  });

  it('fails on a network error, without trying again', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(searchMetadata('Neblina')).resolves.toEqual({ status: 'failed' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('searchMetadata: timeout and abort', () => {
  it.each([
    ['the answer', hangingFetch],
    ['the body', hangingBody],
  ])('fails after 10 s waiting for %s', async (_case, implementation) => {
    fetchMock.mockImplementation(implementation);
    const settled = vi.fn();

    void searchMetadata('Neblina').then(settled);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({ status: 'failed' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the answer', hangingFetch],
    ['the body', hangingBody],
  ])('says aborted when the caller gives up waiting for %s', async (_case, implementation) => {
    fetchMock.mockImplementation(implementation);
    const controller = new AbortController();
    const removed = vi.spyOn(controller.signal, 'removeEventListener');

    const search = searchMetadata('Neblina', { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();

    await expect(search).resolves.toEqual({ status: 'aborted' });
    expect(removed).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('makes no request with a signal already aborted', async () => {
    await expect(searchMetadata('Neblina', { signal: AbortSignal.abort() })).resolves.toEqual({
      status: 'aborted',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets the next search abort the previous one', async () => {
    fetchMock.mockImplementationOnce(hangingFetch).mockResolvedValueOnce(answer(empty));
    const first = new AbortController();

    const older = searchMetadata('Nebli', { signal: first.signal });
    first.abort();
    const newer = searchMetadata('Neblina', { signal: new AbortController().signal });

    await expect(older).resolves.toEqual({ status: 'aborted' });
    await expect(newer).resolves.toEqual({ status: 'ok', candidates: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('searchMetadata: too many searches', () => {
  it('waits for the time in Retry-After', async () => {
    fetchMock.mockResolvedValue(tooMany('40'));

    await expect(searchMetadata('Neblina')).resolves.toEqual({
      status: 'rate-limited',
      retryUntil: NOW + 40_000,
    });
    expect(getRetryUntil()).toBe(NOW + 40_000);
  });

  it.each([undefined, '', '0', '-5', 'soon', 'Infinity', 'Thu, 01 Jan 2026 12:05:00 GMT'])(
    'waits 60 s when Retry-After is %j',
    async (header) => {
      fetchMock.mockResolvedValue(tooMany(header));

      await expect(searchMetadata('Neblina')).resolves.toEqual({
        status: 'rate-limited',
        retryUntil: NOW + 60_000,
      });
    },
  );

  it('sends nothing until the time is up, from any later opening', async () => {
    fetchMock.mockResolvedValueOnce(tooMany('40')).mockResolvedValueOnce(answer(empty));
    await searchMetadata('Neblina');
    const waiting = { status: 'rate-limited', retryUntil: NOW + 40_000 };

    // Each opening of the dialog brings its own signal; another work brings another term.
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(
      searchMetadata('Neblina', { signal: new AbortController().signal }),
    ).resolves.toEqual(waiting);
    await vi.advanceTimersByTimeAsync(29_999);
    await expect(
      searchMetadata('Valkíria de Ferro', { signal: new AbortController().signal }),
    ).resolves.toEqual(waiting);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // The end of the wait sends nothing by itself.
    await vi.advanceTimersByTimeAsync(1);
    expect(getRetryUntil()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(searchMetadata('Neblina')).resolves.toEqual({ status: 'ok', candidates: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('records the wait even when the caller had given up', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(() => {
      controller.abort();
      return Promise.resolve(tooMany('40'));
    });

    await expect(searchMetadata('Neblina', { signal: controller.signal })).resolves.toEqual({
      status: 'aborted',
    });
    expect(getRetryUntil()).toBe(NOW + 40_000);
  });
});
