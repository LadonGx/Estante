export const ROUTES = {
  library: '/',
  new: '/novos',
  history: '/historico',
  import: '/importar',
  work: '/obra/:workId',
  reader: '/ler/:workFileId',
  settings: '/configuracoes',
} as const;

/** Filter values of the `Ler ▾` menu; feature 05 reads them from the `tipo` query param. */
export type LibraryKind = 'manga' | 'comic' | 'book' | 'document';

export function workPath(workId: string): string {
  return `/obra/${encodeURIComponent(workId)}`;
}

export function readerPath(workFileId: string): string {
  return `/ler/${encodeURIComponent(workFileId)}`;
}

export function libraryKindPath(kind: LibraryKind): string {
  return `/?tipo=${kind}`;
}
