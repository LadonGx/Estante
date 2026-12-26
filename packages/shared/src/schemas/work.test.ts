import { describe, expect, expectTypeOf, it } from 'vitest';
import { defaultWorkFields, newId, workSchema, type Work, type WorkKind } from '../index';

function makeValidWork(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    title: 'Berserk',
    sortTitle: 'berserk',
    seriesKey: null,
    kind: 'manga',
    authors: ['Kentaro Miura'],
    description: null,
    genres: ['dark fantasy'],
    year: 1989,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    ...overrides,
  };
}

describe('workSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<Work['kind']>().toEqualTypeOf<WorkKind>();
    expectTypeOf<Work['source']>().toEqualTypeOf<
      { type: 'local' } | { type: 'group'; groupId: string; state: 'active' | 'closed' }
    >();
    expectTypeOf<Work['authors']>().toEqualTypeOf<string[]>();
    expectTypeOf<Work['genres']>().toEqualTypeOf<string[]>();
    expectTypeOf<Work['year']>().toEqualTypeOf<number | null>();
    expectTypeOf<Work['seriesKey']>().toEqualTypeOf<string | null>();
    expectTypeOf<Work['coverKey']>().toEqualTypeOf<string | null>();
    expectTypeOf<Work['lastReadAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<Work['hiddenFromHistoryAt']>().toEqualTypeOf<string | null>();
  });

  it('accepts a valid local work', () => {
    const record = makeValidWork();
    const result = workSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('accepts a valid group work in both states', () => {
    for (const state of ['active', 'closed']) {
      const record = makeValidWork({ source: { type: 'group', groupId: 'grp_1', state } });
      expect(workSchema.safeParse(record).success).toBe(true);
    }
  });

  it('accepts an empty sortTitle and null optional fields', () => {
    const record = makeValidWork({
      sortTitle: '',
      seriesKey: null,
      description: null,
      year: null,
      lastReadAt: null,
    });
    expect(workSchema.safeParse(record).success).toBe(true);
  });

  it('rejects an unknown source.type', () => {
    expect(workSchema.safeParse(makeValidWork({ source: { type: 'remote' } })).success).toBe(false);
  });

  it('rejects a group source without a groupId or with an empty groupId', () => {
    expect(
      workSchema.safeParse(makeValidWork({ source: { type: 'group', state: 'active' } })).success,
    ).toBe(false);
    expect(
      workSchema.safeParse(
        makeValidWork({ source: { type: 'group', groupId: '', state: 'active' } }),
      ).success,
    ).toBe(false);
    expect(
      workSchema.safeParse(
        makeValidWork({ source: { type: 'group', groupId: '   ', state: 'active' } }),
      ).success,
    ).toBe(false);
  });

  it('rejects a group source with an unknown state', () => {
    expect(
      workSchema.safeParse(
        makeValidWork({ source: { type: 'group', groupId: 'grp_1', state: 'paused' } }),
      ).success,
    ).toBe(false);
  });

  it('rejects an unknown kind', () => {
    expect(workSchema.safeParse(makeValidWork({ kind: 'novel' })).success).toBe(false);
  });

  it('rejects a title or sortTitle of the wrong type or empty after trim', () => {
    for (const title of ['', '   ', 42, null, undefined]) {
      expect(workSchema.safeParse(makeValidWork({ title })).success).toBe(false);
    }
    expect(workSchema.safeParse(makeValidWork({ sortTitle: 7 })).success).toBe(false);
    expect(workSchema.safeParse(makeValidWork({ sortTitle: null })).success).toBe(false);
  });

  it('rejects non-string or empty authors and genres', () => {
    expect(workSchema.safeParse(makeValidWork({ authors: [''] })).success).toBe(false);
    expect(workSchema.safeParse(makeValidWork({ authors: ['   '] })).success).toBe(false);
    expect(workSchema.safeParse(makeValidWork({ authors: 'Kentaro Miura' })).success).toBe(false);
    expect(workSchema.safeParse(makeValidWork({ genres: [''] })).success).toBe(false);
    expect(workSchema.safeParse(makeValidWork({ genres: null })).success).toBe(false);
  });

  it('rejects years outside 0..9999 and non-integers', () => {
    for (const year of [-1, 10000, 1989.5, '1989', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(workSchema.safeParse(makeValidWork({ year })).success).toBe(false);
    }
  });

  it('rejects invalid lastReadAt and hiddenFromHistoryAt values', () => {
    for (const badDate of [
      'not-a-date',
      '2026-12-15',
      '2026-02-30T12:00:00Z',
      '2026-12-15 12:00:00Z',
    ]) {
      expect(workSchema.safeParse(makeValidWork({ lastReadAt: badDate })).success).toBe(false);
      expect(workSchema.safeParse(makeValidWork({ hiddenFromHistoryAt: badDate })).success).toBe(
        false,
      );
    }
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidWork();
    delete record['updatedAt'];
    expect(workSchema.safeParse(record).success).toBe(false);
  });

  const accepts = (patch: Record<string, unknown>): boolean =>
    workSchema.safeParse(makeValidWork(patch)).success;

  it('accepts every status and null, and rejects the others', () => {
    for (const status of ['ongoing', 'completed', 'hiatus', 'cancelled', null]) {
      expect(accepts({ status })).toBe(true);
    }
    for (const status of ['finished', '', 1, undefined]) expect(accepts({ status })).toBe(false);
  });

  it.each(['themes', 'altTitles'])('takes a list of strings in %s', (field) => {
    expect(accepts({ [field]: [] })).toBe(true);
    expect(accepts({ [field]: ['one', 'two'] })).toBe(true);
    for (const value of [[1], [null], 'one', null, undefined]) {
      expect(accepts({ [field]: value })).toBe(false);
    }
  });

  it('takes a number or null in each external id', () => {
    expect(accepts({ externalIds: { anilist: 30002, mal: null } })).toBe(true);
    expect(accepts({ externalIds: { anilist: null, mal: 2 } })).toBe(true);
    for (const externalIds of [
      { anilist: '1', mal: null },
      { anilist: 1 },
      { mal: 1 },
      null,
      undefined,
    ]) {
      expect(accepts({ externalIds })).toBe(false);
    }
  });

  it('takes null or a complete AniList metadata source', () => {
    const source = { provider: 'anilist', language: 'pt-BR', fetchedAt: '2026-12-26T10:00:00Z' };
    expect(accepts({ metadataSource: null })).toBe(true);
    expect(accepts({ metadataSource: source })).toBe(true);
    for (const metadataSource of [
      { ...source, provider: 'mal' },
      { ...source, language: 1 },
      { ...source, fetchedAt: '2026-12-26' },
      { ...source, fetchedAt: '2026-02-30T10:00:00Z' },
      { provider: 'anilist', language: 'en' },
      undefined,
    ]) {
      expect(accepts({ metadataSource })).toBe(false);
    }
  });

  it('takes a string or null in customCoverKey', () => {
    expect(accepts({ customCoverKey: 'covers/work-1' })).toBe(true);
    expect(accepts({ customCoverKey: null })).toBe(true);
    for (const customCoverKey of [1, undefined]) {
      expect(accepts({ customCoverKey })).toBe(false);
    }
  });
});
