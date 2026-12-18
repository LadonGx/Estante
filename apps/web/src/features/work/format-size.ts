const sizeFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

const UNITS = ['KB', 'MB', 'GB', 'TB'] as const;

/** Formats a byte count in pt-BR with 1024-based units (`812 KB`, `12,4 MB`, `1,2 GB`). */
export function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }

  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${sizeFormatter.format(value)} ${UNITS[unitIndex]}`;
}
