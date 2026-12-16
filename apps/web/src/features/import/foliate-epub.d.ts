declare module '*vendor/foliate-js/epub.js' {
  export type FoliateLanguageMap = string | Record<string, string>;

  export interface FoliateContributor {
    name?: FoliateLanguageMap;
    sortAs?: FoliateLanguageMap;
    role?: string | string[];
  }

  export interface FoliateCollection {
    name?: FoliateLanguageMap;
    position?: string | number;
  }

  export type FoliateAuthorEntry = string | FoliateContributor | Record<string, string>;
  export type FoliateCollectionEntry = string | FoliateCollection;

  export interface FoliateMetadata {
    title?: FoliateLanguageMap;
    description?: string;
    author?: FoliateAuthorEntry | FoliateAuthorEntry[];
    belongsTo?: {
      series?: FoliateCollectionEntry | FoliateCollectionEntry[] | null;
      collection?: FoliateCollectionEntry | FoliateCollectionEntry[] | null;
    };
  }

  export interface FoliateLoader {
    loadText: (name: string) => Promise<string | null> | string | null;
    loadBlob: (name: string, type?: string) => Promise<Blob | null> | Blob | null;
    getSize: (name: string) => number;
    sha1?: (data: Uint8Array) => Promise<Uint8Array>;
  }

  export class EPUB {
    metadata?: FoliateMetadata;
    constructor(loader: FoliateLoader);
    init(): Promise<this>;
    getCover(): Promise<Blob | null>;
    destroy(): void;
  }
}
