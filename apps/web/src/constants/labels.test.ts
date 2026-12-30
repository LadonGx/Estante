import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ACTIVITY_LABELS,
  FEEDBACK_LABELS,
  HISTORY_LABELS,
  KIND_LABELS,
  KIND_SINGULAR_LABELS,
  LIBRARY_LABELS,
  METADATA_LABELS,
  NEW_LABELS,
  POSITION_LABELS,
  READER_CONTROLS_SHORTCUTS,
  REMOVE_WORK_LABELS,
  RESERVED_TAB_NAMES,
  SETTINGS_LANGUAGE_LABELS,
  SETTINGS_SECTION_LABELS,
  TECH_LABELS,
  TRACKER_NAMES,
  WORK_LABELS,
  WORK_MENU_LABELS,
  WORK_STATUS_LABELS,
  FILE_LIST_LABELS,
  IMPORT_TOAST_LABELS,
  LOADING_LABELS,
  READER_ERROR_LABELS,
  REIMPORT_LABELS,
  IMPORT_LABELS,
  SETTINGS_LABELS,
  genreLabel,
  themeLabel,
} from './labels';

describe('spec 15 labels', () => {
  it('names the drop overlay', () => {
    expect(IMPORT_LABELS.dropToImport).toBe('Solte para importar');
  });

  it('counts the ready files, in the singular for a queue of one', () => {
    expect(IMPORT_LABELS.readyCount(0, 1)).toBe('0 de 1 pronto');
    expect(IMPORT_LABELS.readyCount(1, 1)).toBe('1 de 1 pronto');
    expect(IMPORT_LABELS.readyCount(2, 5)).toBe('2 de 5 prontos');
  });

  it('explains the pause with and without an estimate', () => {
    expect(IMPORT_LABELS.noSpaceDialog.description('86 MB')).toBe(
      'Faltam cerca de 86 MB para o próximo arquivo. A fila parou, e o que já entrou está salvo.',
    );
    expect(IMPORT_LABELS.noSpaceDialog.description(null)).toBe(
      'Falta espaço para o próximo arquivo. A fila parou, e o que já entrou está salvo.',
    );
  });

  it('says which item a button of the queue acts on', () => {
    expect(IMPORT_LABELS.viewWorkOf('Valkíria de Ferro, Vol. 1')).toBe(
      'Ver obra de Valkíria de Ferro, Vol. 1',
    );
    expect(IMPORT_LABELS.removeItem('Rascunhos antigos')).toBe('Remover Rascunhos antigos da fila');
  });

  it('writes the storage texts', () => {
    expect(SETTINGS_LABELS.used('500,9 MB')).toBe('500,9 MB usados');
    expect(SETTINGS_LABELS.ofQuota('10,1 GB')).toBe('de 10,1 GB');
    const { freeSpaceBefore, freeSpaceLink, freeSpaceAfter } = SETTINGS_LABELS;
    expect(`${freeSpaceBefore}${freeSpaceLink}${freeSpaceAfter}`).toBe(
      'Para liberar espaço, remova obras na Biblioteca.',
    );
  });
});

describe('spec 12 labels', () => {
  it.each<[string, (count: number) => string, string, string]>([
    [
      'marked read',
      FEEDBACK_LABELS.filesMarkedRead,
      '1 arquivo marcado como lido',
      '3 arquivos marcados como lidos',
    ],
    [
      'marked unread',
      FEEDBACK_LABELS.filesMarkedUnread,
      '1 arquivo marcado como não lido',
      '3 arquivos marcados como não lidos',
    ],
    ['imported', IMPORT_TOAST_LABELS.done, '1 arquivo importado', '3 arquivos importados'],
    ['failed', IMPORT_TOAST_LABELS.failed, '1 arquivo falhou', '3 arquivos falharam'],
    [
      'duplicates',
      IMPORT_TOAST_LABELS.duplicates,
      '1 arquivo já estava na biblioteca',
      '3 arquivos já estavam na biblioteca',
    ],
  ])('agrees in number: %s', (_case, label, one, three) => {
    expect(label(1)).toBe(one);
    expect(label(3)).toBe(three);
  });

  it('describes the running import', () => {
    expect(IMPORT_TOAST_LABELS.running(1, 1)).toBe('Importando 1 arquivo');
    expect(IMPORT_TOAST_LABELS.running(3, 5)).toBe('Importando 3 de 5 arquivos');
  });

  it('fills the parameters of the other messages', () => {
    expect(FEEDBACK_LABELS.markedRead('Obra')).toBe('Obra: marcação de lido salva');
    expect(FEEDBACK_LABELS.markedUnread('Obra')).toBe('Obra: marcação de não lido salva');
    expect(LOADING_LABELS.opening('Cap. 5')).toBe('Abrindo Cap. 5');
    expect(LOADING_LABELS.page(14)).toBe('Carregando a página 14');
    expect(READER_ERROR_LABELS.pageTitle(14)).toBe('A página 14 não abriu');
    expect(REIMPORT_LABELS.reading(40)).toBe('Lendo 40%');
  });
});

describe('FILE_LIST_LABELS', () => {
  it('confirms deleting one file in the singular and several in the plural', () => {
    expect(FILE_LIST_LABELS.confirmDeleteFiles(1)).toBe(
      'Excluir 1 arquivo? Ele será apagado deste aparelho.',
    );
    expect(FILE_LIST_LABELS.confirmDeleteFiles(3)).toBe(
      'Excluir 3 arquivos? Eles serão apagados deste aparelho.',
    );
  });

  it('counts selected files in the singular and the plural', () => {
    expect(FILE_LIST_LABELS.selected(1)).toBe('selecionado');
    expect(FILE_LIST_LABELS.selected(2)).toBe('selecionados');
  });
});

describe('spec 14 labels', () => {
  it('names documents without a file format, which frees "PDFs" for a category', () => {
    expect(KIND_LABELS.document).toBe('Documentos');
    expect(KIND_SINGULAR_LABELS.document).toBe('Documento');
    expect(RESERVED_TAB_NAMES).toContain('Documentos');
    expect(RESERVED_TAB_NAMES).not.toContain('PDFs');
  });

  it.each([
    [
      'chapter',
      5,
      'Os 5 capítulos (148,6 MB) serão apagados deste aparelho. Não dá para desfazer.',
    ],
    ['chapter', 1, 'O capítulo (148,6 MB) será apagado deste aparelho. Não dá para desfazer.'],
    ['volume', 1, 'O volume (148,6 MB) será apagado deste aparelho. Não dá para desfazer.'],
    ['file', 1, 'O arquivo (148,6 MB) será apagado deste aparelho. Não dá para desfazer.'],
    ['file', 2, 'Os 2 arquivos (148,6 MB) serão apagados deste aparelho. Não dá para desfazer.'],
  ] as const)('describes the removal of a %s work with %i', (unit, count, expected) => {
    expect(REMOVE_WORK_LABELS.description(unit, count, '148,6 MB')).toBe(expected);
  });

  it('counts works, hours and minutes', () => {
    expect(LIBRARY_LABELS.workCount(1)).toBe('1 obra');
    expect(LIBRARY_LABELS.workCount(6)).toBe('6 obras');
    expect(ACTIVITY_LABELS.minutes(18)).toBe('Há 18 min');
    expect(ACTIVITY_LABELS.hours(1)).toBe('Há 1 hora');
    expect(ACTIVITY_LABELS.hours(2)).toBe('Há 2 horas');
    expect(ACTIVITY_LABELS.imported(ACTIVITY_LABELS.hours(2))).toBe('Importado há 2 horas');
    expect(ACTIVITY_LABELS.imported(ACTIVITY_LABELS.now)).toBe('Importado agora');
  });

  it('fills the parameters of the other texts', () => {
    expect(REMOVE_WORK_LABELS.title('Obra')).toBe('Remover Obra?');
    expect(WORK_MENU_LABELS.menuOf('Obra')).toBe('Mais opções de Obra');
    expect(LIBRARY_LABELS.noResultsFor('obra')).toBe('Nada com “obra”');
    expect(LIBRARY_LABELS.emptyTab('Livros')).toBe('Nada em Livros');
    expect(HISTORY_LABELS.play('Obra')).toBe('Continuar Obra');
    expect(NEW_LABELS.play('Obra', 'Cap. 1')).toBe('Ler Obra, Cap. 1');
    expect(POSITION_LABELS.page(14, 24)).toBe('Pág. 14 de 24');
    expect(POSITION_LABELS.percent(42)).toBe('42% lido');
    expect(TECH_LABELS.converted('CBR', 'CBZ')).toBe('CBR, convertido para CBZ');
  });
});

describe('feature 16 labels', () => {
  it('names every work status', () => {
    expect(WORK_STATUS_LABELS).toEqual({
      ongoing: 'Em lançamento',
      completed: 'Finalizado',
      hiatus: 'Em hiato',
      cancelled: 'Cancelado',
    });
  });

  it('has the labels of the work page', () => {
    expect(WORK_LABELS.back).toBe('Biblioteca');
    expect(WORK_LABELS.continueShort).toBe('Continuar');
    expect(WORK_LABELS.fileDetails).toBe('Detalhes do arquivo');
    expect(WORK_LABELS.searchMetadata).toBe('Buscar metadados');
    expect(WORK_LABELS.swapMetadata).toBe('Trocar metadados');
    expect(WORK_LABELS.noSynopsisTitle).toBe('Esta obra ainda não tem sinopse');
    expect(WORK_LABELS.noSynopsisHint).toBe(
      'Busque pelo título no AniList e escolha a obra certa antes de confirmar.',
    );
    expect(WORK_LABELS.fillByHand).toBe('Preencher à mão');
    expect(WORK_LABELS.altTitles).toBe('Outros títulos');
    expect(WORK_LABELS.themes).toBe('Temas');
    expect(WORK_LABELS.trackers).toBe('Trackers');
    expect(WORK_LABELS.opensInNewTab).toBe('(abre em nova aba)');
    expect(WORK_LABELS.onYourShelf).toBe('Na sua estante');
    expect(WORK_LABELS.readCount).toBe('Lidos');
    expect(WORK_LABELS.readOf(3, '5 capítulos')).toBe('3 de 5 capítulos');
    expect(WORK_LABELS.size).toBe('Tamanho');
    expect(WORK_LABELS.addedAt).toBe('Adicionada em');
    expect(WORK_LABELS.metadataCredit).toBe('Dados do AniList');
    expect(TRACKER_NAMES).toEqual({ anilist: 'AniList', mal: 'MyAnimeList' });
  });

  it('has the labels of the file list and the metadata dialog', () => {
    expect(FILE_LIST_LABELS.file).toBe('Arquivo');
    expect(FILE_LIST_LABELS.tabs).toBe('Capítulos e volumes');
    expect(FILE_LIST_LABELS.searchChapter).toBe('Capítulo nº');
    expect(FILE_LIST_LABELS.searchVolume).toBe('Volume nº');
    expect(FILE_LIST_LABELS.noNumber('12')).toBe('Nada com o número 12');

    expect(METADATA_LABELS).toMatchObject({
      title: 'Qual destas é a sua obra?',
      searchField: 'Título da obra',
      search: 'Buscar',
      results: 'Obras encontradas',
      searching: 'Buscando no AniList',
      comicNotice: 'O AniList quase não tem HQs ocidentais.',
      englishSynopsis: 'Sinopse em inglês',
      noSynopsis: 'Sem sinopse',
      swapCover: 'Trocar também a capa pela da fonte',
      apply: 'Usar estes dados',
      cancel: 'Cancelar',
      emptyTitle: 'Nenhuma obra com esse título',
      emptyHint: 'Tente o nome original ou um título mais curto. Você também pode preencher à mão.',
      searchAgain: 'Buscar de novo',
      fillByHand: 'Preencher à mão',
      failedTitle: 'A busca não respondeu',
      failedHint: 'Confira a conexão e tente de novo. Nada mudou na sua obra.',
      retry: 'Tentar de novo',
      rateLimitOver: 'Já dá para buscar de novo.',
      offline: 'Sem internet',
      applied: 'Dados aplicados',
      appliedWithoutCover: 'Dados aplicados. A capa não pôde ser trocada.',
    });
    expect(METADATA_LABELS.rateLimited(40)).toBe('Muitas buscas seguidas. Tente de novo em 40 s');
    expect(FEEDBACK_LABELS.applyMetadataFailed).toBe('Não deu para aplicar os dados');
  });

  it('names the new work differently when the file brought a synopsis', () => {
    expect(IMPORT_LABELS.outcomes.new).toBe('Obra nova, ainda sem sinopse');
    expect(IMPORT_LABELS.outcomes['new-with-synopsis']).toBe('Obra nova');
  });

  it('has the language setting texts', () => {
    expect(SETTINGS_SECTION_LABELS.metadata).toBe('Idioma e metadados');
    expect(SETTINGS_LABELS.language).toBe('Idioma');
    expect(SETTINGS_LABELS.languageHint).toBe(
      'Vale para gêneros, temas e sinopses buscados na internet. O que não houver neste idioma vem em inglês.',
    );
    expect(SETTINGS_LANGUAGE_LABELS).toEqual({
      'pt-BR': 'Português (Brasil)',
      en: 'Inglês',
    });
    expect(FEEDBACK_LABELS.metadataLanguageFailed).toBe('Não deu para salvar o idioma');
  });
});

describe('reader shortcuts', () => {
  it('declares no action that no shortcut has', () => {
    type Action = (typeof READER_CONTROLS_SHORTCUTS)[number]['action'];
    // Checked by the typecheck: the types are gone when the test runs.
    expectTypeOf<Extract<Action, 'scroll'>>().toBeNever();
  });
});

describe('genreLabel and themeLabel', () => {
  it('returns the stored text in English, even with outer spaces', () => {
    expect(genreLabel('Action', 'en')).toBe('Action');
    expect(genreLabel('  Slice of Life  ', 'en')).toBe('  Slice of Life  ');
    expect(themeLabel('School', 'en')).toBe('School');
    expect(themeLabel('  time skip  ', 'en')).toBe('  time skip  ');
  });

  it.each([
    ['Action', 'Ação'],
    ['Adventure', 'Aventura'],
    ['Comedy', 'Comédia'],
    ['Drama', 'Drama'],
    ['Ecchi', 'Ecchi'],
    ['Fantasy', 'Fantasia'],
    ['Horror', 'Terror'],
    ['Mahou Shoujo', 'Mahou Shoujo'],
    ['Mecha', 'Mecha'],
    ['Music', 'Música'],
    ['Mystery', 'Mistério'],
    ['Psychological', 'Psicológico'],
    ['Romance', 'Romance'],
    ['Sci-Fi', 'Ficção científica'],
    ['Slice of Life', 'Cotidiano'],
    ['Sports', 'Esportes'],
    ['Supernatural', 'Sobrenatural'],
    ['Thriller', 'Suspense'],
  ])('translates the AniList genre %s', (stored, expected) => {
    expect(genreLabel(stored, 'pt-BR')).toBe(expected);
  });

  it.each([
    ['Crime', 'Crime'],
    ['Superhero', 'Super-herói'],
    ['Science Fiction', 'Ficção científica'],
    ['Historical', 'Histórico'],
    ['War', 'Guerra'],
    ['Western', 'Faroeste'],
    ['Humor', 'Humor'],
    ['Biography', 'Biografia'],
    ['Children', 'Infantil'],
    ['Educational', 'Educativo'],
  ])('translates the ComicInfo genre %s', (stored, expected) => {
    expect(genreLabel(stored, 'pt-BR')).toBe(expected);
  });

  it.each([
    ['School', 'Escola'],
    ['Magic', 'Magia'],
    ['Military', 'Militar'],
    ['Historical', 'Histórico'],
    ['Time Skip', 'Salto temporal'],
    ['Shounen', 'Shounen'],
    ['Seinen', 'Seinen'],
    ['Shoujo', 'Shoujo'],
    ['Josei', 'Josei'],
    ['Female Protagonist', 'Protagonista feminina'],
    ['Male Protagonist', 'Protagonista masculino'],
    ['Primarily Teen Cast', 'Elenco predominantemente adolescente'],
    ['Tragedy', 'Tragédia'],
    ['Revenge', 'Vingança'],
    ['Survival', 'Sobrevivência'],
    ['Travel', 'Viagem'],
    ['Swordplay', 'Combate com espadas'],
    ['Demons', 'Demônios'],
    ['Dragons', 'Dragões'],
    ['Post-Apocalyptic', 'Pós-apocalíptico'],
    ['Coming of Age', 'Amadurecimento'],
    ['Isekai', 'Isekai'],
    ['Philosophy', 'Filosofia'],
  ])('translates the theme %s', (stored, expected) => {
    expect(themeLabel(stored, 'pt-BR')).toBe(expected);
  });

  it('keeps an unknown genre or theme as stored', () => {
    expect(genreLabel('Made Up', 'pt-BR')).toBe('Made Up');
    expect(themeLabel('Made Up', 'pt-BR')).toBe('Made Up');
    expect(genreLabel('  Made Up  ', 'pt-BR')).toBe('  Made Up  ');
    expect(themeLabel('  Made Up  ', 'pt-BR')).toBe('  Made Up  ');
  });

  it('ignores case and outer spaces when looking up', () => {
    expect(genreLabel('  aCtIoN  ', 'pt-BR')).toBe('Ação');
    expect(genreLabel('SLICE OF LIFE', 'pt-BR')).toBe('Cotidiano');
    expect(themeLabel('  sChOoL ', 'pt-BR')).toBe('Escola');
    expect(themeLabel(' TIME   SKIP ', 'pt-BR')).toBe(' TIME   SKIP ');
  });

  it('does not mistake properties of Object.prototype for genres or themes', () => {
    expect(genreLabel('constructor', 'pt-BR')).toBe('constructor');
    expect(genreLabel('toString', 'pt-BR')).toBe('toString');
    expect(themeLabel('constructor', 'pt-BR')).toBe('constructor');
    expect(themeLabel('__proto__', 'pt-BR')).toBe('__proto__');
  });
});
