import { toCandidate, type MetadataCandidate } from './anilist-mapping';
import { anilistResponseSchema } from './anilist-schema';

export type MetadataSearchResult =
  /** An empty list means nothing was found. */
  | { status: 'ok'; candidates: MetadataCandidate[] }
  /** `retryUntil` in epoch milliseconds. */
  | { status: 'rate-limited'; retryUntil: number }
  /** Timeout, network, server error or a broken answer. */
  | { status: 'failed' }
  /** By the caller's signal. */
  | { status: 'aborted' };

const ENDPOINT = 'https://graphql.anilist.co';
const TIMEOUT_MS = 10_000;
const DEFAULT_WAIT_SECONDS = 60;

const SEARCH_QUERY = `query ($search: String) {
  Page(perPage: 3) {
    media(search: $search, type: MANGA, isAdult: false) {
      id
      idMal
      title { romaji english native }
      staff { edges { role node { name { full } } } }
      startDate { year }
      status
      genres
      tags { name rank isAdult isGeneralSpoiler isMediaSpoiler }
      description
      coverImage { extraLarge large }
      siteUrl
    }
  }
}`;

// Here and not in the dialog: closing it must not forget that the source asked for a pause.
let retryUntil: number | null = null;

/** The end of the wait in epoch milliseconds, or `null` when there is none or it is over. */
export function getRetryUntil(): number | null {
  if (retryUntil !== null && retryUntil <= Date.now()) retryUntil = null;
  return retryUntil;
}

export function resetMetadataClientForTests(): void {
  retryUntil = null;
}

/** `Retry-After` may be missing or hidden from the page by the browser. */
function waitSeconds(header: string | null): number {
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_WAIT_SECONDS;
}

function readAnswer(body: unknown): MetadataSearchResult {
  const answer = anilistResponseSchema.safeParse(body);
  if (!answer.success) return { status: 'failed' };

  const { media } = answer.data.data.Page;
  const candidates = media.map(toCandidate).filter((candidate) => candidate !== null);
  const broken = media.length > 0 || (answer.data.errors?.length ?? 0) > 0;
  return candidates.length === 0 && broken ? { status: 'failed' } : { status: 'ok', candidates };
}

async function request(search: string, signal: AbortSignal): Promise<MetadataSearchResult> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: SEARCH_QUERY, variables: { search } }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  if (response.status === 429) {
    const seconds = waitSeconds(response.headers.get('Retry-After'));
    retryUntil = Date.now() + seconds * 1000;
    return { status: 'rate-limited', retryUntil };
  }
  if (!response.ok) return { status: 'failed' };
  const body: unknown = await response.json();
  return readAnswer(body);
}

/** One request at most, and none while the source asked to wait. Never rejects. */
export async function searchMetadata(
  term: string,
  options: { signal?: AbortSignal } = {},
): Promise<MetadataSearchResult> {
  const { signal } = options;
  if (signal?.aborted) return { status: 'aborted' };
  const search = term.trim();
  if (search === '') return { status: 'ok', candidates: [] };
  const waiting = getRetryUntil();
  if (waiting !== null) return { status: 'rate-limited', retryUntil: waiting };

  // One controller for both ends; the caller's signal tells them apart afterwards.
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  const timer = setTimeout(abort, TIMEOUT_MS);
  signal?.addEventListener('abort', abort);

  let result: MetadataSearchResult;
  try {
    result = await request(search, controller.signal);
  } catch {
    result = { status: 'failed' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
  return signal?.aborted ? { status: 'aborted' } : result;
}
