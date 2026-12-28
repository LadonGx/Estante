import type { Work } from '@estante/shared';
import { anilistMediaSchema, anilistStaffEdgeSchema, anilistTagSchema } from './anilist-schema';
import { descriptionToText } from './description-to-text';

export interface MetadataCandidate {
  anilistId: number;
  malId: number | null;
  /** English, else romaji, else native. */
  title: string;
  /** Romaji, English and native, without repetition. */
  altTitles: string[];
  authors: string[];
  year: number | null;
  status: Work['status'];
  /** As they come, in English. */
  genres: string[];
  themes: string[];
  /** Plain text. */
  description: string | null;
  coverUrl: string | null;
}

const AUTHOR_ROLES: ReadonlySet<string> = new Set([
  'Story',
  'Art',
  'Story & Art',
  'Original Story',
  'Original Creator',
]);

const STATUSES: ReadonlyMap<string, Work['status']> = new Map([
  ['RELEASING', 'ongoing'],
  ['FINISHED', 'completed'],
  ['HIATUS', 'hiatus'],
  ['CANCELLED', 'cancelled'],
]);

const MIN_THEME_RANK = 60;
const MAX_THEMES = 6;
const COVER_HOST = 'anilist.co';

/** Trimmed, without blanks or repetitions, in the order they came. */
function distinct(values: readonly string[], keyOf = (value: string) => value): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const trimmed = value.trim();
    const key = keyOf(trimmed);
    if (trimmed !== '' && !seen.has(key)) seen.set(key, trimmed);
  }
  return [...seen.values()];
}

/** "Story (chs 1-92)" is "Story". No expression: a long run of spaces would make it quadratic. */
function baseRole(role: string): string {
  const trimmed = role.trim();
  const open = trimmed.endsWith(')') ? trimmed.lastIndexOf('(') : -1;
  return open < 0 ? trimmed : trimmed.slice(0, open).trimEnd();
}

function authorsFrom(edges: readonly unknown[]): string[] {
  return distinct(
    edges.flatMap((item) => {
      const edge = anilistStaffEdgeSchema.safeParse(item);
      return edge.success && AUTHOR_ROLES.has(baseRole(edge.data.role))
        ? [edge.data.node.name.full]
        : [];
    }),
  );
}

function themesFrom(tags: readonly unknown[]): string[] {
  const wanted = tags
    .flatMap((item) => {
      const tag = anilistTagSchema.safeParse(item);
      if (!tag.success) return [];
      const { rank, isAdult, isGeneralSpoiler, isMediaSpoiler } = tag.data;
      const hidden = isAdult || isGeneralSpoiler || isMediaSpoiler;
      return rank >= MIN_THEME_RANK && !hidden ? [tag.data] : [];
    })
    .sort((a, b) => b.rank - a.rank);
  return distinct(wanted.map((tag) => tag.name)).slice(0, MAX_THEMES);
}

/** Only AniList's own images: the app must not request a picture anywhere else. */
function allowedCover(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(address);
    const known = url.hostname === COVER_HOST || url.hostname.endsWith(`.${COVER_HOST}`);
    return url.protocol === 'https:' && known ? url.href : null;
  } catch {
    return null;
  }
}

/** One item of the search, or `null` when it cannot be read. Values pass `workSchema`. */
export function toCandidate(item: unknown): MetadataCandidate | null {
  const parsed = anilistMediaSchema.safeParse(item);
  if (!parsed.success) return null;
  const media = parsed.data;

  const { romaji, english, native } = media.title;
  const altTitles = distinct(
    [romaji, english, native].map((name) => name ?? ''),
    (name) => name.toLowerCase(),
  );
  const title = english?.trim() || romaji?.trim() || native?.trim();
  if (!title) return null;

  return {
    anilistId: media.id,
    malId: media.idMal ?? null,
    title,
    altTitles,
    authors: authorsFrom(media.staff?.edges ?? []),
    year: media.startDate?.year ?? null,
    status: STATUSES.get(media.status ?? '') ?? null,
    genres: distinct(
      (media.genres ?? []).filter((genre): genre is string => typeof genre === 'string'),
      (genre) => genre.toLowerCase(),
    ),
    themes: themesFrom(media.tags ?? []),
    description: descriptionToText(media.description ?? null),
    coverUrl: allowedCover(media.coverImage?.extraLarge) ?? allowedCover(media.coverImage?.large),
  };
}
