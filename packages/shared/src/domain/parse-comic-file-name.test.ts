import { describe, expect, it } from 'vitest';
import {
  cleanComicTitle,
  parseComicFileNames,
  type ParsedComicName,
} from './parse-comic-file-name';
import { toSortTitle } from './sort-title';

const NO_SERIES: ReadonlySet<string> = new Set();

function library(...titles: string[]): ReadonlySet<string> {
  return new Set(titles.map(toSortTitle));
}

/** One name imported alone. */
function parse(fileName: string, existing = NO_SERIES): ParsedComicName | undefined {
  return parseComicFileNames([fileName], existing)[0];
}

/** `[series, volume, chapter, title]`. */
type Row = [string | null, number | null, number | null, string | null];

function parsed([series, volume, chapter, title]: Row): ParsedComicName {
  return { series, volume, chapter, title };
}

describe('parseComicFileNames: the table of the spec', () => {
  it.each<[string, Row]>([
    [
      '[Grupo] Cronicas_da_Neblina_-_Cap_05_-_O_Observatorio.cbz',
      ['Cronicas da Neblina', null, 5, 'O Observatorio'],
    ],
    ['Valkíria de Ferro Vol. 1 (2024) (Digital).cbr', ['Valkíria de Ferro', 1, null, null]],
    ['Horizonte de Cobre #003.cbz', ['Horizonte de Cobre', null, 3, null]],
    ['Neblina v02 c010.5.cbz', ['Neblina', 2, 10.5, null]],
    ['Cidade 2049.cbz', [null, null, null, 'Cidade 2049']],
    ['Cartas do Mar Interior.cbz', [null, null, null, 'Cartas do Mar Interior']],
    ['Falcão Noturno 001 (2016) (Digital) (Zona-Equipe).cbr', ['Falcão Noturno', null, 1, null]],
    ['Neblina (Edição Especial).cbz', [null, null, null, 'Neblina (Edição Especial)']],
    ['Cap 05.cbz', [null, null, 5, null]],
  ])('%s', (fileName, row) => {
    expect(parse(fileName)).toEqual(parsed(row));
  });

  it('accepts a bare number for a series already in the library', () => {
    expect(parse('Neblina 3.cbz', library('Neblina'))).toEqual(parsed(['Neblina', null, 3, null]));
    expect(parse('Neblina 3.cbz')).toEqual(parsed([null, null, null, 'Neblina 3']));
  });
});

describe('parseComicFileNames: names found in the wild', () => {
  it.each<[string, Row]>([
    ['Jardim de Vidro Volume 3.cbz', ['Jardim de Vidro', 3, null, null]],
    ['Jardim de Vidro vol.12.cbz', ['Jardim de Vidro', 12, null, null]],
    ['Jardim de Vidro - Capítulo 7 - A Estufa.cbz', ['Jardim de Vidro', null, 7, 'A Estufa']],
    ['Jardim de Vidro CAPITULO 7.cbr', ['Jardim de Vidro', null, 7, null]],
    ['Ponte Alta Ch. 21.cbz', ['Ponte Alta', null, 21, null]],
    ['Ponte Alta chapter 21.cbz', ['Ponte Alta', null, 21, null]],
    ['Ponte Alta Ed. 4.cbz', ['Ponte Alta', null, 4, null]],
    ['Ponte Alta Edição 4: O Retorno.cbz', ['Ponte Alta', null, 4, 'O Retorno']],
    ['Ponte Alta # 3.cbz', [null, null, null, 'Ponte Alta # 3']],
    ['Ponte_Alta_v01_(pt-BR).cbz', ['Ponte Alta', 1, null, null]],
    ['Ponte Alta c001 (Web) (Equipe Farol).cbz', ['Ponte Alta', null, 1, null]],
    ['Ponte Alta - 12 [Equipe Farol].cbz', ['Ponte Alta', null, 12, null]],
    ['[Farol] Ponte Alta - 12.5 (HD).cbr', ['Ponte Alta', null, 12.5, null]],
    ['O Cartógrafo 007.CBZ', ['O Cartógrafo', null, 7, null]],
    ['O Cartógrafo Vol. 2 (2019, Digital, Color).cbz', ['O Cartógrafo', 2, null, null]],
    ['O Cartógrafo Vol 2 Cap 14 (Zona) Mapas.cbz', ['O Cartógrafo', 2, 14, 'Mapas']],
    ['O Cartógrafo (Parte 2) Vol 1.cbz', ['O Cartógrafo (Parte 2)', 1, null, null]],
    ['O Cartógrafo (Parte 2) 001.cbz', ['O Cartógrafo (Parte 2)', null, 1, null]],
    ['Sal & Ferrugem (2021) 004.cbz', ['Sal & Ferrugem', null, 4, null]],
    ['Vila 3 Irmãos - c02.cbz', ['Vila 3 Irmãos', null, 2, null]],
    ['Capitão 2 Luas Vol. 1.cbz', ['Capitão 2 Luas', 1, null, null]],
    ['Doc 5.cbz', [null, null, null, 'Doc 5']],
    ['Arc 2.cbz', [null, null, null, 'Arc 2']],
    ['Marca 7.cbz', [null, null, null, 'Marca 7']],
    ['Mc 10.cbz', [null, null, null, 'Mc 10']],
    ['Vila 3.cbz', [null, null, null, 'Vila 3']],
    ['Grupo C e V no Farol.cbz', [null, null, null, 'Grupo C e V no Farol']],
    ['Neblina Edição Especial.cbz', [null, null, null, 'Neblina Edição Especial']],
    ['Neblina Volume Único.cbz', [null, null, null, 'Neblina Volume Único']],
    ['Neblina (Vol. 2).cbz', [null, null, null, 'Neblina (Vol. 2)']],
    ['Neblina Vol 1-3.cbz', [null, null, null, 'Neblina Vol 1-3']],
    ['Neblina c001-010.cbz', [null, null, null, 'Neblina c001-010']],
    ['Neblina Cap 10,5.cbz', [null, null, null, 'Neblina Cap 10,5']],
    ['Neblina V3NT0.cbz', [null, null, null, 'Neblina V3NT0']],
    ['Neblina - 003 - O Farol.cbz', [null, null, null, 'Neblina - 003 - O Farol']],
    ['C4 no Porto.cbz', [null, null, null, 'C4 no Porto']],
    ['v02 - A Travessia.cbz', [null, 2, null, 'A Travessia']],
    ['001.cbz', [null, null, 1, null]],
    ['Neblina (Zona-Equipe).cbz', [null, null, null, 'Neblina (Zona-Equipe)']],
    ['Neblina (Digital, Zona).cbz', [null, null, null, 'Neblina (Digital, Zona)']],
    ['Neblina 3 (Zona).cbz', [null, null, null, 'Neblina 3 (Zona)']],
    ['Neblina [sem fim.cbz', [null, null, null, 'Neblina [sem fim']],
  ])('%s', (fileName, row) => {
    expect(parse(fileName)).toEqual(parsed(row));
  });

  it('keeps the spelling of the name while ignoring accents and case to compare', () => {
    const existing = library('Crônicas da Neblina');

    expect(parse('CRONICAS DA NEBLINA 9.cbz', existing)?.series).toBe('CRONICAS DA NEBLINA');
    // Decomposed accents, as some systems write them.
    const decomposed = 'Crônicas da Neblina Capítulo 9.cbz'.normalize('NFD');
    expect(parse(decomposed)?.chapter).toBe(9);
  });
});

describe('parseComicFileNames: the closed list of rule 2', () => {
  it.each([
    ['year', ['1900', '1999', '2024', '2099']],
    [
      'edition',
      ['digital', 'web', 'web-dl', 'scan', 'hq', 'hd', 'raw', 'fixed', 'v2', 'v3', 'color'],
    ],
    [
      'edition',
      ['colored', 'uncensored', 'complete', 'omnibus', 'tankobon', 'oficial', 'official'],
    ],
    ['language', ['pt', 'pt-br', 'ptbr', 'br', 'en', 'eng', 'jp', 'jpn', 'es', 'esp', 'fr']],
    ['language', ['de', 'it', 'kr', 'portugues', 'english', 'ingles', 'espanol', 'japanese']],
  ])('removes every %s tag', (_group, tags) => {
    for (const tag of [...tags, ...tags.map((tag) => tag.toUpperCase())]) {
      expect(parse(`Farol (${tag}).cbz`)?.title).toBe('Farol');
    }
  });

  it('ignores accents and reads a list split by commas', () => {
    expect(parse('Farol (Português).cbz')?.title).toBe('Farol');
    expect(parse('Farol (Inglês, Español).cbz')?.title).toBe('Farol');
    expect(parse('(Digital) Farol (2020, pt-BR) de Vidro.cbz')?.title).toBe('Farol de Vidro');
  });

  it.each(['1899', '2100', 'digital edition', 'v4', 'latino'])(
    'keeps (%s), which is not on the list',
    (tag) => {
      expect(parse(`Farol (${tag}).cbz`)?.title).toBe(`Farol (${tag})`);
    },
  );
});

describe('parseComicFileNames: numbers from 1900 to 2099', () => {
  it.each(['1900', '1984', '2099', '01999'])('never reads "%s" as a chapter', (number) => {
    const existing = library('Cidade');
    const names = [`Cidade - ${number}.cbz`, 'Cidade - 2000.cbz', `Cidade ${number}.cbz`];

    for (const result of parseComicFileNames(names, existing)) {
      expect(result.series).toBeNull();
      expect(result.chapter).toBeNull();
    }
  });

  it.each(['1899', '2100'])('reads "%s", outside the range', (number) => {
    expect(parse(`Cidade - ${number}.cbz`)?.chapter).toBe(Number(number));
  });

  it('still reads a year-like number after a marker', () => {
    expect(parse('Cidade #2000.cbz')).toEqual(parsed(['Cidade', null, 2000, null]));
  });
});

describe('parseComicFileNames: the batch', () => {
  it('groups bare numbers that share the remaining text', () => {
    const results = parseComicFileNames(
      ['Neblina 3 (Zona).cbz', 'NEBLINA 4.cbr', 'Farol 1.cbz'],
      NO_SERIES,
    );

    expect(results).toEqual([
      parsed(['Neblina', null, 3, null]),
      parsed(['NEBLINA', null, 4, null]),
      parsed([null, null, null, 'Farol 1']),
    ]);
  });

  it('does not carry over to another batch', () => {
    expect(parse('Neblina 3.cbz')?.series).toBeNull();
    expect(parse('Neblina 4.cbz')?.series).toBeNull();
  });

  it('counts neither books and documents nor names that carry a marker', () => {
    const results = parseComicFileNames(
      ['Neblina 3.cbz', 'Neblina 4.epub', 'Neblina 5.pdf', 'Neblina Vol 6.cbz', 'Neblina 2050.cbz'],
      NO_SERIES,
    );

    expect(results[0]).toEqual(parsed([null, null, null, 'Neblina 3']));
    expect(results[1]).toEqual(parsed([null, null, null, null]));
    expect(results[2]).toEqual(parsed([null, null, null, null]));
  });

  it('keeps one result per name, in order, around the books', () => {
    const results = parseComicFileNames(
      ['Neblina 1.cbz', 'Neblina 2.epub', 'Neblina 2.cbz'],
      NO_SERIES,
    );

    expect(results.map((result) => result.chapter)).toEqual([1, null, 2]);
  });

  it('lets one leading zero vouch for the others', () => {
    const results = parseComicFileNames(['Neblina 001.cbz', 'Neblina 2.cbz'], NO_SERIES);

    expect(results.map((result) => result.series)).toEqual(['Neblina', 'Neblina']);
  });

  it('gives five chapters in any order the same series', () => {
    const names = [4, 1, 5, 3, 2].map((n) => `Crônicas da Neblina - ${n}.cbz`);

    const results = parseComicFileNames(names, NO_SERIES);

    expect(results.map((result) => result.chapter)).toEqual([4, 1, 5, 3, 2]);
    expect(new Set(results.map((result) => result.series))).toEqual(
      new Set(['Crônicas da Neblina']),
    );
  });

  it('uses an existing series with the number before a group', () => {
    expect(parse('Neblina 3 (Zona).cbz', library('Neblina'))).toEqual(
      parsed(['Neblina', null, 3, null]),
    );
  });
});

// The four doubts answered by the coordinator, one block each.
describe('parseComicFileNames: single letters and Ed', () => {
  it.each(['Vitamina C 2', 'Neblina V 2', 'Tio Ed 2', 'Neblina # 2', 'Neblina Ed2'])(
    'does not read a marker in "%s"',
    (name) => {
      expect(parse(`${name}.cbz`)).toEqual(parsed([null, null, null, name]));
    },
  );

  it.each<[string, Row]>([
    ['Neblina c010', ['Neblina', null, 10, null]],
    ['Neblina V02', ['Neblina', 2, null, null]],
    ['Neblina #3', ['Neblina', null, 3, null]],
    ['Neblina Ed.2', ['Neblina', null, 2, null]],
    ['Neblina Vol 2', ['Neblina', 2, null, null]],
    ['Neblina Cap5', ['Neblina', null, 5, null]],
    ['Neblina Ch.5', ['Neblina', null, 5, null]],
    ['Neblina Volume.5', ['Neblina', 5, null, null]],
    ['Neblina#3', [null, null, null, 'Neblina#3']],
    ['Neblina-v2', [null, null, null, 'Neblina-v2']],
  ])('reads "%s" as expected', (name, row) => {
    expect(parse(`${name}.cbz`)).toEqual(parsed(row));
  });
});

describe('parseComicFileNames: a bare number after a volume', () => {
  it.each<[string, Row]>([
    ['Neblina v02 005', ['Neblina', 2, 5, null]],
    ['Neblina Vol. 2 - 5', ['Neblina', 2, 5, null]],
    ['Neblina v02 005 (Zona)', ['Neblina', 2, 5, null]],
    ['Neblina v02 (Zona) 005', ['Neblina', 2, 5, null]],
    ['Neblina v02 5', ['Neblina', 2, null, '5']],
    ['Neblina Vol 3 Parte 2', ['Neblina', 3, null, 'Parte 2']],
    ['Neblina Vol 3 Parte 02', ['Neblina', 3, null, 'Parte 02']],
    ['Neblina Vol 3: 02', ['Neblina', 3, null, '02']],
    ['Neblina v02 2001', ['Neblina', 2, null, '2001']],
    ['Neblina v02 - 1999', ['Neblina', 2, null, '1999']],
    ['Neblina Cap 5 - 2', ['Neblina', null, 5, '2']],
    ['Neblina Vol 1 Cap 5 - 002', ['Neblina', 1, 5, '002']],
  ])('%s', (name, row) => {
    expect(parse(`${name}.cbz`)).toEqual(parsed(row));
  });

  it('is not vouched for by the batch or the library', () => {
    const existing = library('Neblina Vol 3', 'Neblina');

    const results = parseComicFileNames(['Neblina Vol 3 1.cbz', 'Neblina Vol 3 2.cbz'], existing);

    expect(results.map((result) => result.chapter)).toEqual([null, null]);
  });
});

describe('parseComicFileNames: a repeated marker', () => {
  it.each<[string, Row]>([
    ['Neblina Cap 3 - Plano C4', ['Neblina', null, 3, 'Plano C4']],
    ['Neblina Cap 1 Cap 2', ['Neblina', null, 1, 'Cap 2']],
    ['Neblina Vol 1 - Depois do V2', ['Neblina', 1, null, 'Depois do V2']],
    ['Neblina v01 c002 - Antes do Vol 9', ['Neblina', 1, 2, 'Antes do Vol 9']],
  ])('%s', (name, row) => {
    expect(parse(`${name}.cbz`)).toEqual(parsed(row));
  });
});

describe('parseComicFileNames: a second marker inside a title', () => {
  it.each<[string, Row]>([
    ['Neblina Vol 1 - Plano C4', ['Neblina', 1, null, 'Plano C4']],
    ['Neblina Cap 3 - Depois do V2', ['Neblina', null, 3, 'Depois do V2']],
    ['Neblina Cap 12 - Fim do Volume 1', ['Neblina', null, 12, 'Fim do Volume 1']],
    // Still structure: next to the first one, or a chapter written in full.
    ['Neblina Vol 1 C4', ['Neblina', 1, 4, null]],
    ['Neblina v02 - c010', ['Neblina', 2, 10, null]],
    ['Neblina Cap 7 - Volume 2', ['Neblina', 2, 7, null]],
    ['Neblina Vol 2 - Título - Cap 14', ['Neblina', 2, 14, null]],
  ])('%s', (name, row) => {
    expect(parse(`${name}.cbz`)).toEqual(parsed(row));
  });
});

describe('parseComicFileNames: the version of a scan', () => {
  it.each<[string, Row]>([
    ['Neblina 005 v2', ['Neblina', null, 5, null]],
    ['Neblina 05v2 (Digital)', ['Neblina', null, 5, null]],
    ['Neblina_005v3', ['Neblina', null, 5, null]],
    ['Neblina c005 v2', ['Neblina', null, 5, null]],
    ['Neblina - Cap 05 v2', ['Neblina', null, 5, null]],
    ['Neblina v02 - c010 v3', ['Neblina', 2, 10, null]],
    // A volume, not a version.
    ['Neblina v2', ['Neblina', 2, null, null]],
    ['Neblina 005 v02', ['Neblina 005', 2, null, null]],
    ['Neblina 2 v3', ['Neblina 2', 3, null, null]],
  ])('%s', (name, row) => {
    expect(parse(`${name}.cbz`)).toEqual(parsed(row));
  });

  it('joins the version to the other chapters', () => {
    const names = ['Neblina 004.cbz', 'Neblina 005 v2.cbz', 'Neblina 006.cbz'];
    expect(parseComicFileNames(names, NO_SERIES).map((name) => name.series)).toEqual([
      'Neblina',
      'Neblina',
      'Neblina',
    ]);
  });
});

describe('parseComicFileNames: an upper case C alone', () => {
  it('is title text without a second file or the series', () => {
    expect(parse('Estação C4.cbz')).toEqual(parsed([null, null, null, 'Estação C4']));
    expect(cleanComicTitle('Estação C4.cbz')).toBe('Estação C4');
  });

  it('is a chapter with one of them, or with a leading zero', () => {
    const batch = parseComicFileNames(['Neblina C4.cbz', 'Neblina C5.cbz'], NO_SERIES);
    expect(batch).toEqual([parsed(['Neblina', null, 4, null]), parsed(['Neblina', null, 5, null])]);
    expect(parse('Neblina C4.cbz', library('Neblina'))).toEqual(parsed(['Neblina', null, 4, null]));
    expect(parse('Neblina C04.cbz')).toEqual(parsed(['Neblina', null, 4, null]));
    expect(parse('Neblina c4.cbz')).toEqual(parsed(['Neblina', null, 4, null]));
  });
});

describe('parseComicFileNames: dots instead of spaces', () => {
  it.each<[string, Row]>([
    ['Neblina.v01', ['Neblina', 1, null, null]],
    ['Neblina.Vol.03.Cap.12', ['Neblina', 3, 12, null]],
    ['Horizonte.de.Cobre.03', ['Horizonte de Cobre', null, 3, null]],
    ['Neblina.005.(2024).(Digital)', ['Neblina', null, 5, null]],
    ['[Grupo].Neblina.Ed.3', ['Neblina', null, 3, null]],
    ['Neblina.c010.5', ['Neblina', null, 10.5, null]],
    ['Neblina.-.Cap.05.-.O.Observatorio', ['Neblina', null, 5, 'O Observatorio']],
    ['S.O.S.04', ['S.O.S', null, 4, null]],
    ['Cidade.2049', [null, null, null, 'Cidade 2049']],
    ['Neblina.V3NT0', [null, null, null, 'Neblina V3NT0']],
    // With a space anywhere, the dots are part of the name.
    ['Dr. Neblina 3.5', [null, null, null, 'Dr. Neblina 3.5']],
  ])('%s', (name, row) => {
    expect(parse(`${name}.cbr`)).toEqual(parsed(row));
  });

  it('cleans the title too', () => {
    expect(cleanComicTitle('Cartas.do.Mar.Interior.(Digital).cbz')).toBe('Cartas do Mar Interior');
  });
});

describe('parseComicFileNames: the batch needs two different numbers', () => {
  it.each([[['Neblina 3.cbz', 'Neblina 3 (Digital).cbz']], [['Neblina 3.cbz', 'Neblina 3.cbr']]])(
    'does not group %j',
    (names) => {
      for (const result of parseComicFileNames(names, NO_SERIES)) {
        expect(result.series).toBeNull();
      }
    },
  );

  it('counts all three files of 3, 3 and 4', () => {
    const results = parseComicFileNames(
      ['Neblina 3.cbz', 'Neblina 3 (Digital).cbz', 'Neblina 4.cbz'],
      NO_SERIES,
    );

    expect(results).toEqual([3, 3, 4].map((chapter) => parsed(['Neblina', null, chapter, null])));
  });
});

describe('cleanComicTitle', () => {
  it.each([
    ['[Grupo] Cronicas_da_Neblina.cbz', 'Cronicas da Neblina'],
    ['Neblina (Edição Especial).cbz', 'Neblina (Edição Especial)'],
    ['Neblina 3 (Zona).cbz', 'Neblina 3 (Zona)'],
    ['Falcão Noturno 001 (2016) (Zona-Equipe).cbr', 'Falcão Noturno 001'],
    ['Cap 05 (Zona).cbz', 'Cap 05'],
    ['Ponte Alta Vol. 2 (Zona) (Digital).cbz', 'Ponte Alta Vol. 2'],
    // Nothing is left after rule 2: better the raw name than an empty one.
    ['[Grupo].cbz', '[Grupo]'],
    ['(2024).cbz', '(2024)'],
    ['___.cbz', '___'],
    // Books and documents keep the current title rule.
    ['[Autor]_Farol_(Digital).epub', '[Autor] Farol (Digital)'],
    ['Farol (2024).pdf', 'Farol (2024)'],
  ])('cleans %s', (fileName, expected) => {
    expect(cleanComicTitle(fileName)).toBe(expected);
  });
});

describe('parseComicFileNames: very long names', () => {
  // Long enough that a quadratic pass would hit the test timeout.
  const size = 200_000;

  it.each([
    ['open brackets', '['.repeat(size)],
    ['open parentheses', '('.repeat(size)],
    ['nested groups', `${'('.repeat(size / 2)}${')'.repeat(size / 2)}`],
    ['separators', `Farol ${'- '.repeat(size / 2)}x Cap 1`],
    ['dots', `Farol${'.'.repeat(size)}x`],
    ['dotted words', 'a1.'.repeat(size / 4)],
    ['repeated short markers', `Farol v1 ${'x C4 '.repeat(size / 5)}`],
    ['repeated versions', `Farol ${'c05 v2 '.repeat(size / 7)}`],
    ['spaces', `Farol${' '.repeat(size)}x`],
    ['underscores', `Farol${'_'.repeat(size)}x`],
    ['digits', `Farol ${'1'.repeat(size)}x`],
    ['markers', 'c1 '.repeat(size / 3)],
    ['groups after a marker', `Farol v1 ${'(z) '.repeat(size / 4)}`],
  ])('handles %s', (_case, name) => {
    expect(parseComicFileNames([`${name}.cbz`], NO_SERIES)).toHaveLength(1);
    expect(cleanComicTitle(`${name}.cbz`)).not.toBe('');
  });

  it('does not take a run of digits too long to be a number', () => {
    const name = `Farol - ${'9'.repeat(400)}`;

    expect(parse(`${name}.cbz`)).toEqual(parsed([null, null, null, name]));
  });
});
