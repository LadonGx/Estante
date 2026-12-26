import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_READER_SETTINGS,
  defaultWorkFields,
  withAppSettingsDefaults,
  withReaderSettingsDefaults,
  withWorkDefaults,
  type AppSettings,
  type ReaderSettings,
  type Work,
} from '../index';

type Row = Record<string, unknown>;

/** The helpers take stored rows, which may hold anything: the casts stand for that. */
const work = (row: unknown): Row => withWorkDefaults(row as Work) as unknown as Row;
const reader = (row: unknown): Row =>
  withReaderSettingsDefaults(row as ReaderSettings) as unknown as Row;
const app = (row: unknown): Row => withAppSettingsDefaults(row as AppSettings) as unknown as Row;

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const OLD_VISUAL = { mode: 'longStrip', direction: 'rtl', background: 'oled', fit: 'width' };
const OLD_TEXT = { theme: 'sepia', font: 'sans', fontSize: 120, columnWidthCh: 60 };

describe.each([
  ['withWorkDefaults', work],
  ['withReaderSettingsDefaults', reader],
  ['withAppSettingsDefaults', app],
])('%s', (_name, fill) => {
  it('returns undefined for undefined and leaves a row that is not an object alone', () => {
    for (const row of [undefined, null, 1, 'row', true]) expect(fill(row)).toBe(row);
  });
});

describe('withWorkDefaults', () => {
  it('adds the new fields to an old row without mutating it', () => {
    const row = deepFreeze({ id: 'a', title: 'Old', year: 'soon', extra: { kept: 1 } });
    const filled = work(row);
    expect(filled).toEqual({ ...row, ...defaultWorkFields() });
    expect(filled['extra']).toBe(row.extra);
    expect(row).not.toHaveProperty('status');
  });

  it('returns the same row when nothing is missing', () => {
    const row = deepFreeze({ title: 7, ...defaultWorkFields() });
    expect(work(row)).toBe(row);
  });

  it('replaces only the bad field among good ones', () => {
    const good = {
      status: 'completed',
      themes: ['one'],
      altTitles: ['two'],
      externalIds: { anilist: 1, mal: 2 },
      metadataSource: { provider: 'anilist', language: 'en', fetchedAt: '2026-12-26T10:00:00Z' },
      customCoverKey: 'covers/work-1',
    };
    const filled = work(deepFreeze({ ...good, themes: 'one' }));
    expect(filled).toEqual({ ...good, themes: [] });
    expect(filled['externalIds']).toBe(good.externalIds);
  });
});

describe('withAppSettingsDefaults', () => {
  const newFields = {
    metadataLanguage: 'pt-BR',
    organizeByFileName: true,
    progressBar: 'bottom',
    defaultComicKind: 'comic',
  };

  it('adds only the new fields, leaving old ones valid or not', () => {
    const row = deepFreeze({ theme: 'neon', sidebar: 'yes', unknown: 1 });
    expect(app(row)).toEqual({ ...row, ...newFields });
  });

  it('returns the same row when nothing is missing', () => {
    const row = deepFreeze({ ...DEFAULT_APP_SETTINGS, theme: 'neon' });
    expect(app(row)).toBe(row);
  });

  it('replaces only the bad field among good ones', () => {
    const row = deepFreeze({
      ...DEFAULT_APP_SETTINGS,
      metadataLanguage: 'fr',
      organizeByFileName: false,
      progressBar: 'top',
    });
    expect(app(row)).toEqual({ ...row, metadataLanguage: 'pt-BR' });
  });
});

describe('withReaderSettingsDefaults', () => {
  it('fills both sections of an old row, keeping old and unknown fields', () => {
    const row = deepFreeze({
      workId: 'w',
      extra: true,
      visual: { ...OLD_VISUAL, mode: 'sideways', unknown: 1 },
      text: { ...OLD_TEXT, fontSize: 'big', unknown: 2 },
    });
    expect(reader(row)).toEqual({
      workId: 'w',
      extra: true,
      visual: { ...DEFAULT_READER_SETTINGS.visual, ...row.visual },
      text: { ...row.text, progressBar: null },
    });
  });

  it('returns the same row when nothing is missing', () => {
    const row = deepFreeze({
      visual: { ...DEFAULT_READER_SETTINGS.visual, mode: 'sideways' },
      text: { ...DEFAULT_READER_SETTINGS.text },
    });
    expect(reader(row)).toBe(row);
  });

  it('replaces only the bad field among good ones and keeps the untouched section', () => {
    const row = deepFreeze({
      visual: { ...DEFAULT_READER_SETTINGS.visual, brightness: 10, stripGap: 12 },
      text: { ...DEFAULT_READER_SETTINGS.text, progressBar: 'left' },
    });
    const filled = reader(row);
    expect(filled['visual']).toEqual({ ...row.visual, brightness: 100 });
    expect(filled['text']).toBe(row.text);
  });

  it.each([undefined, null, 'visual', 5, [], new Date(0)])(
    'uses the complete default section when it is %j',
    (section) => {
      const filled = reader({ workId: 'w', visual: section, text: section });
      expect(filled['visual']).toEqual(DEFAULT_READER_SETTINGS.visual);
      expect(filled['text']).toEqual(DEFAULT_READER_SETTINGS.text);
      expect(filled['visual']).not.toBe(DEFAULT_READER_SETTINGS.visual);
    },
  );
});
