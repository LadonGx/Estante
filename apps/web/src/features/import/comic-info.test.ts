import { describe, expect, it } from 'vitest';

import { isPageEntry, parseComicInfo, sortPageNames } from './comic-info';

describe('isPageEntry', () => {
  it.each(['a.jpg', 'a.JPEG', 'dir/a.png', 'a.webp', 'a.avif', 'a.GIF', 'x/y/z/page 01.Png'])(
    'accepts %s',
    (name) => expect(isPageEntry(name)).toBe(true),
  );

  it.each([
    'ComicInfo.xml',
    'notes.txt',
    'folder/',
    'noextension',
    '__MACOSX/page1.png',
    'dir/__MACOSX/page1.png',
    '__MACOSX/._page1.png',
    '.DS_Store',
    '.hidden.png',
    'dir/.hidden/page1.png',
    'a.jpg.bak',
  ])('rejects %s', (name) => expect(isPageEntry(name)).toBe(false));
});

describe('sortPageNames', () => {
  it('sorts naturally: page2 before page10', () => {
    expect(sortPageNames(['page10.png', 'page1.png', 'page2.png'])).toEqual([
      'page1.png',
      'page2.png',
      'page10.png',
    ]);
  });

  it('is case-insensitive and keeps folders together', () => {
    expect(sortPageNames(['b/2.png', 'a/10.png', 'A/9.png', 'b/10.png'])).toEqual([
      'A/9.png',
      'a/10.png',
      'b/2.png',
      'b/10.png',
    ]);
  });

  it('does not mutate its input', () => {
    const input = ['b', 'a'];
    sortPageNames(input);
    expect(input).toEqual(['b', 'a']);
  });
});

describe('parseComicInfo', () => {
  it('parses a full document', () => {
    const info = parseComicInfo(`<?xml version="1.0"?>
      <ComicInfo>
        <Series> Coleção Teste </Series><Number>1.5</Number><Volume>2</Volume>
        <Title>O Começo</Title><Writer>Ana Lima, Bruno Reis ,</Writer>
        <Summary>Uma história &amp; tanto.</Summary><Genre>Aventura,Humor</Genre>
        <Year>2020</Year><Manga>YesAndRightToLeft</Manga><PageCount>3</PageCount>
      </ComicInfo>`);
    expect(info).toEqual({
      series: 'Coleção Teste',
      number: 1.5,
      volume: 2,
      title: 'O Começo',
      writers: ['Ana Lima', 'Bruno Reis'],
      summary: 'Uma história & tanto.',
      genres: ['Aventura', 'Humor'],
      year: 2020,
      kind: 'manga',
    });
  });

  it('turns missing and empty values into null / []', () => {
    expect(
      parseComicInfo('<ComicInfo><Series>  </Series><Title/><Writer></Writer></ComicInfo>'),
    ).toEqual({
      series: null,
      number: null,
      volume: null,
      title: null,
      writers: [],
      summary: null,
      genres: [],
      year: null,
      kind: null,
    });
  });

  it('returns an all-empty result when there is no ComicInfo root', () => {
    expect(parseComicInfo('<Other><Series>X</Series></Other>').series).toBeNull();
    expect(parseComicInfo('').series).toBeNull();
  });

  it('ignores unknown tags and non-numeric numbers', () => {
    const info = parseComicInfo(
      '<ComicInfo><Foo>1</Foo><Number>abc</Number><Volume>1a</Volume><Year>x</Year></ComicInfo>',
    );
    expect(info.number).toBeNull();
    expect(info.volume).toBeNull();
    expect(info.year).toBeNull();
  });

  it('treats the ComicInfo -1 default as unset for Number, Volume and Year', () => {
    const info = parseComicInfo(
      '<ComicInfo><Number>-1</Number><Volume>-1</Volume><Year>-1</Year></ComicInfo>',
    );
    expect(info.number).toBeNull();
    expect(info.volume).toBeNull();
    expect(info.year).toBeNull();
  });

  it('rejects negative volumes and non-positive years, but keeps 0 volume and any other Number', () => {
    expect(parseComicInfo('<ComicInfo><Volume>-3</Volume></ComicInfo>').volume).toBeNull();
    expect(parseComicInfo('<ComicInfo><Year>0</Year></ComicInfo>').year).toBeNull();
    expect(parseComicInfo('<ComicInfo><Year>-2020</Year></ComicInfo>').year).toBeNull();
    expect(parseComicInfo('<ComicInfo><Volume>0</Volume></ComicInfo>').volume).toBe(0);
    expect(parseComicInfo('<ComicInfo><Number>0</Number></ComicInfo>').number).toBe(0);
    expect(parseComicInfo('<ComicInfo><Number>-2</Number></ComicInfo>').number).toBe(-2);
    expect(parseComicInfo('<ComicInfo><Number>0.5</Number></ComicInfo>').number).toBe(0.5);
  });

  it('keeps string values that look like numbers as text', () => {
    const info = parseComicInfo('<ComicInfo><Title>1984</Title><Series>007</Series></ComicInfo>');
    expect(info.title).toBe('1984');
    expect(info.series).toBe('007');
  });

  it.each([
    ['Yes', 'manga'],
    ['yes', 'manga'],
    ['YesAndRightToLeft', 'manga'],
    ['YESANDRIGHTTOLEFT', 'manga'],
    ['No', 'comic'],
    ['no', 'comic'],
    ['Unknown', null],
    ['', null],
  ] as const)('Manga=%j gives kind %s', (value, kind) => {
    expect(parseComicInfo(`<ComicInfo><Manga>${value}</Manga></ComicInfo>`).kind).toBe(kind);
  });

  it('matches tag names case-insensitively', () => {
    const info = parseComicInfo('<comicinfo><series>S</series><MANGA>yes</MANGA></comicinfo>');
    expect(info.series).toBe('S');
    expect(info.kind).toBe('manga');
  });

  it('takes the first of repeated tags and tolerates attributes', () => {
    const info = parseComicInfo(
      '<ComicInfo><Series lang="pt">A</Series><Series>B</Series></ComicInfo>',
    );
    expect(info.series).toBe('A');
  });
});
