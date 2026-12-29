import { describe, expect, it } from 'vitest';
import { metadataSearchTerm } from './search-term';

describe('metadataSearchTerm', () => {
  it.each([
    ['Neblina #03', 'Neblina'],
    ['Valkíria de Ferro Vol. 2', 'Valkíria de Ferro'],
    ['Horizonte de Cobre Cap. 12', 'Horizonte de Cobre'],
    ['Cartas do Mar Interior - 004', 'Cartas do Mar Interior'],
  ])('leaves out what belongs to one file: %s', (title, term) => {
    expect(metadataSearchTerm(title)).toBe(term);
  });

  it.each(['Crônicas da Neblina', 'Neblina 2099', 'Vol. 2', ''])('keeps %j as it is', (title) => {
    expect(metadataSearchTerm(title)).toBe(title);
  });
});
