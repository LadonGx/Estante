import { describe, expect, it } from 'vitest';
import {
  appSettingsSchema,
  DEFAULT_APP_SETTINGS,
  DEFAULT_READER_SETTINGS,
  defaultWorkFields,
  displayCoverKey,
  effectiveProgressBar,
  newId,
  readerSettingsSchema,
  workSchema,
} from '../index';

const NOW = '2026-12-15T10:00:00.000Z';
const base = () => ({
  id: newId(),
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  ownerId: null,
});

describe('defaults', () => {
  it('pass their own schemas', () => {
    const work = {
      ...base(),
      title: 'Test Work',
      sortTitle: 'test work',
      seriesKey: null,
      kind: 'comic',
      authors: [],
      description: null,
      genres: [],
      year: null,
      coverKey: null,
      lastReadAt: null,
      hiddenFromHistoryAt: null,
      source: { type: 'local' },
      ...defaultWorkFields(),
    };
    expect(workSchema.parse(work)).toEqual(work);

    const settings = { ...base(), workId: newId(), ...DEFAULT_READER_SETTINGS };
    expect(readerSettingsSchema.parse(settings)).toEqual(settings);

    const app = { ...base(), ...DEFAULT_APP_SETTINGS };
    expect(appSettingsSchema.parse(app)).toEqual(app);
  });

  it('matches the spec values of the app settings', () => {
    expect(DEFAULT_APP_SETTINGS).toEqual({
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
      metadataLanguage: 'pt-BR',
      organizeByFileName: true,
      progressBar: 'bottom',
      defaultComicKind: 'comic',
    });
    expect(Object.isFrozen(DEFAULT_APP_SETTINGS)).toBe(true);
  });

  it('gives fresh work fields on each call', () => {
    const first = defaultWorkFields();
    const second = defaultWorkFields();
    expect(first).toEqual({
      status: null,
      themes: [],
      altTitles: [],
      externalIds: { anilist: null, mal: null },
      metadataSource: null,
      customCoverKey: null,
    });
    expect(first.themes).not.toBe(second.themes);
    expect(first.altTitles).not.toBe(second.altTitles);
    expect(first.externalIds).not.toBe(second.externalIds);
  });
});

describe('displayCoverKey', () => {
  it.each([
    { coverKey: 'covers/a', customCoverKey: null, expected: 'covers/a' },
    { coverKey: 'covers/a', customCoverKey: 'covers/work-1', expected: 'covers/work-1' },
    { coverKey: null, customCoverKey: 'covers/work-1', expected: 'covers/work-1' },
    { coverKey: null, customCoverKey: null, expected: null },
  ])('$customCoverKey over $coverKey is $expected', ({ expected, ...work }) => {
    expect(displayCoverKey(work)).toBe(expected);
  });
});

describe('effectiveProgressBar', () => {
  it('follows the app setting only when the work has none', () => {
    expect(effectiveProgressBar(null, 'top')).toBe('top');
    expect(effectiveProgressBar('left', 'top')).toBe('left');
    expect(effectiveProgressBar('hidden', 'bottom')).toBe('hidden');
  });
});
