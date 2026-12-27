import type { AppSettings } from '../schemas/app-settings';
import type { BaseRecord } from '../schemas/base-record';

/** Every user field of `AppSettings`, as a fresh install has it. */
export const DEFAULT_APP_SETTINGS: Readonly<Omit<AppSettings, keyof BaseRecord>> = Object.freeze({
  theme: 'matte',
  sidebar: false,
  gridDensity: 'comfortable',
  showContinueReading: true,
  librarySort: 'title',
  metadataLanguage: 'pt-BR',
  organizeByFileName: true,
  progressBar: 'bottom',
  defaultComicKind: 'comic',
});
