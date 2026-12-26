import { describe, expect, it } from 'vitest';
import {
  FEEDBACK_LABELS,
  FILE_LIST_LABELS,
  IMPORT_TOAST_LABELS,
  LOADING_LABELS,
  READER_ERROR_LABELS,
  REIMPORT_LABELS,
} from './labels';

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
