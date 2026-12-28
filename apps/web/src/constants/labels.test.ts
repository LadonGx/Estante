import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_LABELS,
  FEEDBACK_LABELS,
  HISTORY_LABELS,
  KIND_LABELS,
  KIND_SINGULAR_LABELS,
  LIBRARY_LABELS,
  NEW_LABELS,
  POSITION_LABELS,
  REMOVE_WORK_LABELS,
  RESERVED_TAB_NAMES,
  TECH_LABELS,
  WORK_MENU_LABELS,
  FILE_LIST_LABELS,
  IMPORT_TOAST_LABELS,
  LOADING_LABELS,
  READER_ERROR_LABELS,
  REIMPORT_LABELS,
  IMPORT_LABELS,
  SETTINGS_LABELS,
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
    [
      'cancelled',
      IMPORT_TOAST_LABELS.cancelled,
      '1 arquivo não foi importado',
      '3 arquivos não foram importados',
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
