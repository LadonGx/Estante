import { newId, workSchema } from '@estante/shared';
import { describe, expect, it } from 'vitest';
import partlyBroken from './__fixtures__/partly-broken.json';
import success from './__fixtures__/success.json';
import { toCandidate, type MetadataCandidate } from './anilist-mapping';

function candidateWith(fields: Record<string, unknown>): MetadataCandidate {
  const candidate = toCandidate({ id: 1, title: { romaji: 'Valkíria de Ferro' }, ...fields });
  if (!candidate) throw new Error('expected a candidate');
  return candidate;
}

/** Throws when a value of the candidate could not be stored in a work. */
function expectStorable(candidate: MetadataCandidate): void {
  const now = '2026-01-01T00:00:00.000Z';
  workSchema.parse({
    id: newId(),
    ownerId: 'local',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    title: candidate.title,
    sortTitle: '',
    seriesKey: null,
    kind: 'manga',
    authors: candidate.authors,
    description: candidate.description,
    genres: candidate.genres,
    year: candidate.year,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    status: candidate.status,
    themes: candidate.themes,
    altTitles: candidate.altTitles,
    externalIds: { anilist: candidate.anilistId, mal: candidate.malId },
    metadataSource: null,
    customCoverKey: null,
  });
}

describe('toCandidate', () => {
  it('reads a whole item', () => {
    expect(toCandidate(success.data.Page.media[0])).toEqual({
      anilistId: 900001,
      malId: 800001,
      title: 'Crônicas da Neblina',
      altTitles: ['Kiri no Nendaiki', 'Crônicas da Neblina', '霧の年代記'],
      authors: ['Ayla Prado', 'Bento Kuroi', 'Caio Lumen', 'Dora Vale'],
      year: 2014,
      status: 'ongoing',
      genres: ['Adventure', 'Fantasy'],
      themes: ['Magic', 'Found Family', 'Ships', 'Cartography', 'Travel', 'Weather'],
      description: 'A town where the fog never lifts.\n\n(Source: invented & saved)',
      coverUrl: 'https://s4.anilist.co/file/invented/large/neblina.jpg',
    });
  });

  it('keeps what it can of an item with wrong or missing fields', () => {
    const [, , , item] = partlyBroken.data.Page.media;

    expect(toCandidate(item)).toEqual({
      anilistId: 900005,
      malId: null,
      title: 'Horizonte de Cobre',
      altTitles: ['Dou no Chiheisen', 'Horizonte de Cobre'],
      authors: ['Joana Ferrão'],
      year: null,
      status: null,
      genres: ['Drama'],
      themes: ['Desert'],
      description: null,
      coverUrl: null,
    });
  });

  it('gives each genre once, without outer spaces', () => {
    const item = { ...success.data.Page.media[0], genres: [' Action ', 'Action', 'Drama', ' '] };

    expect(toCandidate(item)?.genres).toEqual(['Action', 'Drama']);
  });

  it('gives values that a work accepts', () => {
    const items = [...success.data.Page.media, ...partlyBroken.data.Page.media];
    const candidates = items.map(toCandidate).filter((candidate) => candidate !== null);

    expect(candidates).toHaveLength(3);
    candidates.forEach(expectStorable);
  });

  it.each([
    null,
    'Crônicas da Neblina',
    {},
    { id: 1 },
    { id: 0, title: { romaji: 'Neblina' } },
    { id: 1.5, title: { romaji: 'Neblina' } },
    { id: 1, title: { romaji: ' ', english: '', native: null } },
  ])('refuses %j', (item) => {
    expect(toCandidate(item)).toBeNull();
  });

  it('takes the title in English, else romaji, else native', () => {
    const title = (names: Record<string, string>) => candidateWith({ title: names }).title;

    expect(title({ romaji: 'Kiri', english: ' Neblina ', native: '霧' })).toBe('Neblina');
    expect(title({ romaji: 'Kiri', english: '  ', native: '霧' })).toBe('Kiri');
    expect(title({ native: '霧' })).toBe('霧');
  });

  it('does not repeat alternative titles, whatever the case', () => {
    const candidate = candidateWith({
      title: { romaji: ' Neblina ', english: 'NEBLINA', native: '霧' },
    });

    expect(candidate.altTitles).toEqual(['Neblina', '霧']);
  });

  it.each([
    ['RELEASING', 'ongoing'],
    ['FINISHED', 'completed'],
    ['HIATUS', 'hiatus'],
    ['CANCELLED', 'cancelled'],
    ['NOT_YET_RELEASED', null],
    ['SOMETHING_NEW', null],
    ['toString', null],
    [null, null],
  ])('maps the status %s to %s', (status, expected) => {
    expect(candidateWith({ status }).status).toBe(expected);
  });

  it.each([
    ['Story', true],
    ['Art', true],
    ['Story & Art', true],
    ['Original Story', true],
    ['Original Creator', true],
    ['Original Story (vol 1)', true],
    ['Story & Art (chs 1-92) ', true],
    ['Story Assistant', false],
    ['Assistant (Art)', false],
    ['Translator', false],
    ['Lettering (English)', false],
    ['Editor', false],
    ['Character Design', false],
  ])('counts the role "%s" as authorship: %s', (role, counts) => {
    const staff = { edges: [{ role, node: { name: { full: 'Ayla Prado' } } }] };

    expect(candidateWith({ staff }).authors).toEqual(counts ? ['Ayla Prado'] : []);
  });

  it.each([-1, 10_000, 2014.5, '2014', null])('has no year for %j', (year) => {
    expect(candidateWith({ startDate: { year } }).year).toBeNull();
  });

  it.each([
    ['https://anilist.co/a.jpg', 'https://anilist.co/a.jpg'],
    ['https://s4.anilist.co/a.jpg', 'https://s4.anilist.co/a.jpg'],
    ['http://s4.anilist.co/a.jpg', null],
    ['https://example.invalid/a.jpg', null],
    ['https://anilist.co.example.invalid/a.jpg', null],
    ['https://notanilist.co/a.jpg', null],
    ['https://s4.anilist.co@example.invalid/a.jpg', null],
    ['//s4.anilist.co/a.jpg', null],
    ['data:image/png;base64,AAAA', null],
    ['javascript:alert(1)', null],
    ['', null],
  ])('accepts the cover %s as %s', (address, expected) => {
    expect(candidateWith({ coverImage: { extraLarge: address } }).coverUrl).toBe(expected);
  });

  it('falls back to the large cover when the extra large one is missing or refused', () => {
    const large = 'https://s4.anilist.co/large.jpg';

    expect(candidateWith({ coverImage: { large } }).coverUrl).toBe(large);
    expect(
      candidateWith({ coverImage: { extraLarge: 'https://example.invalid/x.jpg', large } })
        .coverUrl,
    ).toBe(large);
  });
});
