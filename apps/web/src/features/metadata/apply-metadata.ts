/** "Usar estes dados": writes what the source has, and takes it back with "Desfazer". */
import { newId, type Work } from '@estante/shared';
import { FEEDBACK_LABELS, METADATA_LABELS } from '../../constants/labels';
import { nowIso } from '../../data/clock';
import { getFileStore } from '../../data/file-store';
import { putFileInWorker } from '../../data/file-store/put-file';
import { workRepo } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { makeThumbnail } from '../import/cover';
import { quotaErrorDescription } from '../settings/settings-feedback';
import type { MetadataCandidate } from './anilist-mapping';

export interface ApplyMetadataParams {
  workId: string;
  candidate: MetadataCandidate;
  swapCover: boolean;
  toast: ToastContextValue;
}

const COVER_TIMEOUT_MS = 10_000;

type MetadataField =
  | 'externalIds'
  | 'altTitles'
  | 'themes'
  | 'status'
  | 'authors'
  | 'genres'
  | 'year'
  | 'description'
  | 'metadataSource'
  | 'customCoverKey';

/** Title, `sortTitle`, `seriesKey`, kind and `coverKey` are not here: they never change. */
export type MetadataPatch = Pick<Work, MetadataField>;

/**
 * `fetchedAt` also tells the applies apart for "Desfazer", so it is always later than the one it
 * replaces, even when two tabs apply within the same millisecond.
 */
function fetchedAtAfter(previous: Work['metadataSource'], now: string): string {
  if (previous === null) return now;
  return new Date(Math.max(Date.parse(now), Date.parse(previous.fetchedAt) + 1)).toISOString();
}

/** `newCoverKey` is the cover already saved from the source, or `null` when there is none. */
export function buildMetadataPatch(
  current: Work,
  candidate: MetadataCandidate,
  newCoverKey: string | null,
  now: string,
): MetadataPatch {
  // Values of an earlier search cannot be edited by hand, so they go; values from the file stay.
  const searched = current.metadataSource !== null;
  const orKept = (found: string[], kept: string[]): string[] =>
    found.length > 0 || searched ? found : kept;
  const otherWork =
    current.externalIds.anilist !== null && current.externalIds.anilist !== candidate.anilistId;

  return {
    externalIds: { anilist: candidate.anilistId, mal: candidate.malId },
    altTitles: candidate.altTitles,
    themes: candidate.themes,
    status: candidate.status,
    authors: orKept(candidate.authors, current.authors),
    genres: orKept(candidate.genres, current.genres),
    year: candidate.year ?? (searched ? null : current.year),
    description: candidate.description || current.description,
    // AniList only has English texts.
    metadataSource: {
      provider: 'anilist',
      language: 'en',
      fetchedAt: fetchedAtAfter(current.metadataSource, now),
    },
    // The cover chosen for another work must not stay with this one.
    customCoverKey: newCoverKey ?? (otherWork ? null : current.customCoverKey),
  };
}

/** Fields of one group only go back together. */
const UNDO_GROUPS: readonly (readonly MetadataField[])[] = [
  ['metadataSource', 'externalIds'],
  ['altTitles'],
  ['themes'],
  ['status'],
  ['authors'],
  ['genres'],
  ['year'],
  ['description'],
  ['customCoverKey'],
];

/** Enough for rows that came out of `workSchema`, which fixes the order of the keys. */
function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function restoreField<F extends MetadataField>(
  patch: Partial<MetadataPatch>,
  before: Work,
  field: F,
): void {
  patch[field] = before[field];
}

/** What the apply changed (`before` to `after`) and nobody changed again since. */
export function buildUndoPatch(current: Work, before: Work, after: Work): Partial<MetadataPatch> {
  // Another search took over, in another tab: the row is its own, also where the values match.
  if (!sameValue(current.metadataSource, after.metadataSource)) return {};
  const patch: Partial<MetadataPatch> = {};
  for (const group of UNDO_GROUPS) {
    const applied = group.some((field) => !sameValue(before[field], after[field]));
    const untouched = group.every((field) => sameValue(current[field], after[field]));
    if (!applied || !untouched) continue;
    for (const field of group) restoreField(patch, before, field);
  }
  return patch;
}

/** The replaced cover an open "Desfazer" may bring back: clean-up must not delete it. */
interface CoverHold {
  key: string | null;
}

const coverHolds = new Set<CoverHold>();

/** One apply, for as long as its "Desfazer" can still be used. */
interface AppliedMetadata {
  workId: string;
  before: Work;
  after: Work;
  hold: CoverHold;
  toast: ToastContextValue;
}

const toastKeys = (workId: string) => ({
  applied: `work-metadata:${workId}`,
  // Their own keys: an error must not replace, without its `onClose`, a "Desfazer" still open.
  applyFailed: `work-metadata-apply-failed:${workId}`,
  undoFailed: `work-metadata-undo-failed:${workId}`,
});

async function deleteBlob(key: string): Promise<void> {
  try {
    await getFileStore().delete(key);
  } catch {
    // Orphaned blob, as in `workRepo`.
  }
}

/** Deletes a cover that neither the work uses nor an open "Desfazer" may bring back. */
async function discardUnusedCover(workId: string, key: string | null): Promise<void> {
  if (key === null) return;
  try {
    // A deleted work uses none.
    const work = await workRepo.get(workId);
    if (work?.customCoverKey === key) return;
    if ([...coverHolds].some((hold) => hold.key === key)) return;
    await deleteBlob(key);
  } catch {
    // Without the row there is no telling what is in use: an orphan beats a lost cover.
  }
}

/**
 * The "Desfazer" of one apply is gone, used or not. `unused` is the only cover it may clean up:
 * the new one, once the undo took it off the work, and otherwise the replaced one. A new cover
 * that a later apply replaced is left to that apply, which may be in another tab, where its
 * "Desfazer" can bring it back and `coverHolds` cannot see it.
 */
function release(
  { workId, before, after, hold }: AppliedMetadata,
  unused: 'before' | 'after' = 'before',
): void {
  coverHolds.delete(hold);
  // An apply that left the cover alone has none to clean up.
  if (before.customCoverKey === after.customCoverKey) return;
  const work = unused === 'after' ? after : before;
  void discardUnusedCover(workId, work.customCoverKey);
}

async function undoMetadata(applied: AppliedMetadata): Promise<void> {
  const { workId, before, after, toast } = applied;
  let undone: { before: Work; after: Work };
  try {
    undone = await workRepo.updateFromCurrent(workId, (current) =>
      buildUndoPatch(current, before, after),
    );
  } catch (error: unknown) {
    const key = toastKeys(workId).undoFailed;
    // Showing the same key would replace an earlier one without its `onClose`.
    toast.dismiss(key);
    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.undoFailed,
      description: quotaErrorDescription(error),
      action: { label: FEEDBACK_LABELS.retry, onClick: () => void undoMetadata(applied) },
      onClose: () => release(applied),
    });
    return;
  }
  // Asked of the write itself: the row may match the earlier cover without the undo putting it
  // there (both `null`, say), and then the new one may still be another tab's to bring back.
  const cameBack = undone.before.customCoverKey !== undone.after.customCoverKey;
  release(applied, cameBack ? 'after' : 'before');
  // Every apply changes `metadataSource`, so an empty patch means that a later search owns the row.
  if (undone.before === undone.after) {
    toast.show({
      key: toastKeys(workId).undoFailed,
      tone: 'info',
      message: FEEDBACK_LABELS.undoFailed,
    });
  }
}

async function downloadCover(url: string): Promise<Blob> {
  const controller = new AbortController();
  // Cleared only after the body: the time limit covers it too.
  const timer = setTimeout(() => controller.abort(), COVER_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Cover request failed: ${response.status}`);
    const image = await response.blob();
    if (!image.type.startsWith('image/')) throw new Error('The cover is not an image');
    return image;
  } finally {
    clearTimeout(timer);
  }
}

type SavedCover = { key: string } | { key: null; error?: unknown };

/** A new key each time, so the screens load the new image. A failure leaves no blob behind. */
async function saveCover(url: string | null): Promise<SavedCover> {
  if (url === null) return { key: null };
  let key: string | null = null;
  try {
    const thumbnail = await makeThumbnail(await downloadCover(url));
    if (thumbnail === null) return { key: null };
    key = `covers/work-${newId()}`;
    await putFileInWorker(key, thumbnail);
    return { key };
  } catch (error: unknown) {
    if (key !== null) await deleteBlob(key);
    return { key: null, error };
  }
}

/** Never rejects. `true` when the data was applied, even if the cover failed. */
export async function applyMetadataWithFeedback(params: ApplyMetadataParams): Promise<boolean> {
  const { workId, candidate, swapCover, toast } = params;
  const keys = toastKeys(workId);
  const cover: SavedCover = swapCover ? await saveCover(candidate.coverUrl) : { key: null };
  const hold: CoverHold = { key: null };

  let rows: { before: Work; after: Work };
  try {
    rows = await workRepo.updateFromCurrent(workId, (current) => {
      const patch = buildMetadataPatch(current, candidate, cover.key, nowIso());
      // Held before the commit: no clean-up may see the row without the old cover and unheld.
      if (patch.customCoverKey !== current.customCoverKey) hold.key = current.customCoverKey;
      coverHolds.add(hold);
      return patch;
    });
  } catch (error: unknown) {
    coverHolds.delete(hold);
    if (cover.key !== null) await deleteBlob(cover.key);
    toast.show({
      key: keys.applyFailed,
      tone: 'error',
      message: FEEDBACK_LABELS.applyMetadataFailed,
      description: quotaErrorDescription(error),
    });
    return false;
  }

  const applied: AppliedMetadata = { workId, ...rows, hold, toast };
  const coverFailed = swapCover && cover.key === null;
  // Closed, not replaced: only closing runs the `onClose` that cleans up after the earlier apply.
  toast.dismiss(keys.applied);
  toast.dismiss(keys.undoFailed);
  toast.dismiss(keys.applyFailed);
  toast.show({
    key: keys.applied,
    tone: 'success',
    message: coverFailed ? METADATA_LABELS.appliedWithoutCover : METADATA_LABELS.applied,
    description: cover.key === null ? quotaErrorDescription(cover.error) : undefined,
    action: { label: FEEDBACK_LABELS.undo, onClick: () => void undoMetadata(applied) },
    onClose: () => release(applied),
  });
  return true;
}
