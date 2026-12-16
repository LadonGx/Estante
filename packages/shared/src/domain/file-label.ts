export interface FormatFileLabelInput {
  volume: number | null;
  number: number | null;
  fallback: string;
}

/**
 * Cleans a raw file name for display fallback:
 * strips the last extension, replaces underscores with spaces, collapses whitespace, and trims.
 */
export function cleanFileName(fileName: string): string {
  const trimmed = fileName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  const withoutExtension = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  return withoutExtension.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Formats the display label of a work file:
 * `Vol. X · Cap. Y` / `Cap. Y` / `Vol. X` / `fallback`.
 */
export function formatFileLabel(input: FormatFileLabelInput): string {
  const { volume, number, fallback } = input;
  if (volume !== null && number !== null) {
    return `Vol. ${volume} \u00B7 Cap. ${number}`;
  }
  if (number !== null) {
    return `Cap. ${number}`;
  }
  if (volume !== null) {
    return `Vol. ${volume}`;
  }
  return fallback;
}
