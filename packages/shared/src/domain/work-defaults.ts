import type { Work } from '../schemas/work';

export type NewWorkFields = Pick<
  Work,
  'status' | 'themes' | 'altTitles' | 'externalIds' | 'metadataSource' | 'customCoverKey'
>;

/** Fresh arrays and objects on each call: rows never share a mutable value. */
export function defaultWorkFields(): NewWorkFields {
  return {
    status: null,
    themes: [],
    altTitles: [],
    externalIds: { anilist: null, mal: null },
    metadataSource: null,
    customCoverKey: null,
  };
}
