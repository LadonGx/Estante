import type { ReaderSettings } from '@estante/shared';
import type { ReaderFit, ReaderMode } from './types';

type StoredVisual = Pick<ReaderSettings['visual'], 'mode' | 'fit'>;

interface SupportedFields {
  mode: ReaderMode;
  fit: ReaderFit;
}

export type SupportedVisual<T extends StoredVisual> = Omit<T, 'mode' | 'fit'> & SupportedFields;

function isSupported<T extends StoredVisual>(settings: T): settings is T & SupportedFields {
  return settings.mode !== 'double' && settings.fit !== 'original';
}

/**
 * How stored settings are shown while the reader has no double pages or original size yet.
 * For display only: the mapped value must never be saved over the stored one.
 */
export function supportedVisual<T extends StoredVisual>(settings: T): SupportedVisual<T> {
  if (isSupported(settings)) return settings;
  const { mode, fit } = settings;
  return {
    ...settings,
    mode: mode === 'double' ? 'single' : mode,
    fit: fit === 'original' ? 'screen' : fit,
  };
}
