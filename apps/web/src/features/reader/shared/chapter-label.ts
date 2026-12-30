import { formatFileLabel, type WorkFile } from '@estante/shared';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';

export interface ChapterLabels {
  /** 'volumes' when every file is a loose volume (volume, no number). */
  noun: 'chapters' | 'volumes';
  /** 'total': "Cap. 4 / 5". 'position': "Cap. 12 · 5 de 5". One for the whole work. */
  format: 'total' | 'position';
  /** 1-based position of the current file. */
  position: number;
  /** How many files the work has. */
  count: number;
  /** The part that may be cut with an ellipsis: "Cap. 4", "Vol. 2", or the label of the file. */
  label: string;
  /** The part that is never cut, without separators around it: "/ 5" or "5 de 5". */
  suffix: string;
  /** The whole text: "Cap. 4 / 5" or "Cap. 12 · 5 de 5". */
  text: string;
}

function isLooseVolume(file: WorkFile): boolean {
  return file.volume !== null && file.number === null;
}

function hasOwnLabel(file: WorkFile): boolean {
  return file.label !== formatFileLabel({ volume: file.volume, number: file.number, fallback: '' });
}

/** `null` when the work has one file (nothing is shown) or the file is not in the list. */
export function chapterLabels(
  files: readonly WorkFile[],
  currentFileId: string,
): ChapterLabels | null {
  const count = files.length;
  const index = files.findIndex((file) => file.id === currentFileId);
  const current = files[index];
  if (count < 2 || current === undefined) return null;

  const noun = files.every(isLooseVolume) ? 'volumes' : 'chapters';
  const numberOf = (file: WorkFile): number | null =>
    noun === 'volumes' ? file.volume : file.number;
  const countsUp = files.every((file, at) => numberOf(file) === at + 1 && !hasOwnLabel(file));
  const position = index + 1;

  if (!countsUp) {
    const suffix = READER_CONTROLS_LABELS.positionOf(position, count);
    const { label } = current;
    return {
      noun,
      format: 'position',
      position,
      count,
      label,
      suffix,
      text: `${label} \u00B7 ${suffix}`,
    };
  }

  const label = formatFileLabel({
    volume: noun === 'volumes' ? position : null,
    number: noun === 'volumes' ? null : position,
    fallback: current.label,
  });
  const suffix = `/ ${count}`;
  return { noun, format: 'total', position, count, label, suffix, text: `${label} ${suffix}` };
}
