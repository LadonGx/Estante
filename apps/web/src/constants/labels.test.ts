import { describe, expect, it } from 'vitest';
import { FILE_LIST_LABELS } from './labels';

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
