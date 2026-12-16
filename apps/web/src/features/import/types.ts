/**
 * Result of the main-thread adapters (`epub.ts`, `pdf.ts`). Missing values are `null` (`[]` for
 * lists). Throwing means the file cannot be read: the coordinator shows `Erro: <message>`.
 */
export interface BookMetadata {
  title: string | null;
  authors: string[];
  description: string | null;
  /** EPUB `belongs-to-collection` or `calibre:series`; always `null` for PDF. */
  series: string | null;
  /** Position in the series (EPUB `group-position` / `calibre:series_index`). */
  seriesIndex: number | null;
  /** `null` for EPUB (reflowable). */
  pageCount: number | null;
  /** Ready thumbnail from `makeThumbnail`, or `null` when there is no usable cover. */
  cover: Blob | null;
}

/** Error the adapters throw with a PT-BR message the queue can show as is. */
export class ImportAdapterError extends Error {
  readonly reason: 'corrupt' | 'encrypted' | 'unknown';

  constructor(reason: 'corrupt' | 'encrypted' | 'unknown', message: string) {
    super(message);
    this.name = 'ImportAdapterError';
    this.reason = reason;
  }
}
