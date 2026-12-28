import type { Progress, WorkFile } from '@estante/shared';
import { POSITION_LABELS } from '../../constants/labels';

export interface FormatPositionInput {
  file: WorkFile;
  progress: Progress | null;
  /** Active files of the work. */
  fileCount: number;
  workTitle: string;
  /** `card` for "Continuar lendo", `history` for Histórico. */
  style: 'card' | 'history';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** `null` when the file was not started. */
function formatProgress(file: WorkFile, progress: Progress | null): string | null {
  if (progress === null) return null;
  if (progress.completed) return POSITION_LABELS.read;

  const { locator, fraction } = progress;
  if (locator === null && !(fraction > 0 && fraction < 1)) return null;

  if (file.pageCount !== null && file.format !== 'epub') {
    if (locator?.type === 'cbz') {
      return POSITION_LABELS.page(clamp(locator.pageIndex + 1, 1, locator.total), locator.total);
    }
    if (locator?.type === 'pdf') {
      return POSITION_LABELS.page(clamp(locator.pageNumber, 1, locator.total), locator.total);
    }
  }
  return POSITION_LABELS.percent(Math.round(clamp(fraction, 0, 1) * 100));
}

/** Where the reading stopped: "Cap. 4 · Pág. 14 de 24" or "Cap. 4, pág. 14 de 24". */
export function formatPosition({
  file,
  progress,
  fileCount,
  workTitle,
  style,
}: FormatPositionInput): string {
  // A lone file named after its work would only repeat the title above.
  const label = fileCount === 1 && file.label === workTitle ? null : file.label;
  const position = formatProgress(file, progress);

  if (position === null) return label ?? '';
  if (label === null) return position;
  if (style === 'card') return `${label} · ${position}`;
  return `${label}, ${position.charAt(0).toLocaleLowerCase('pt-BR')}${position.slice(1)}`;
}
