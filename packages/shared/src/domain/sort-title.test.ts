import { describe, expect, it } from 'vitest';
import { toSortTitle } from './sort-title';

describe('toSortTitle', () => {
  it.each([
    { title: 'Ação Épica', expected: 'acao epica' },
    { title: 'O Senhor dos Anéis', expected: 'o senhor dos aneis' },
    { title: 'The Watchmen', expected: 'the watchmen' },
    { title: '  Café   com\tLeite\n ', expected: 'cafe com leite' },
    { title: 'Übermensch & Ñoño', expected: 'ubermensch & nono' },
    { title: 'ドラゴンボール', expected: 'ドラゴンボール' },
    { title: '   ', expected: '' },
  ])('normalizes "$title" -> "$expected"', ({ title, expected }) => {
    expect(toSortTitle(title)).toBe(expected);
  });
});
