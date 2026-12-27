import type { Work } from '../schemas/work';

/** The cover shown for a work: the one the user chose, else the cover of its first file. */
export function displayCoverKey(work: Pick<Work, 'coverKey' | 'customCoverKey'>): string | null {
  return work.customCoverKey ?? work.coverKey;
}
