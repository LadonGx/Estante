/**
 * Produces the normalized sorting title for a work:
 * lowercase, combining diacritical marks stripped via NFD, collapsed whitespace, trimmed.
 * Leading articles are preserved.
 */
export function toSortTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
