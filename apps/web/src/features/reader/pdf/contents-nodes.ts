import { PDF_LABELS } from '../../../constants/labels';
import type { ContentsNode } from '../shared/reader-contents-panel';
import { isOutlineItemEnabled } from './outline';
import type { OutlineItem } from './types';

export interface PdfContents {
  nodes: ContentsNode[];
  itemOf: ReadonlyMap<string, OutlineItem>;
  idOf: ReadonlyMap<OutlineItem, string>;
}

/** The outline of the document as the contents panel takes it. */
export function toContents(
  outline: readonly OutlineItem[],
  unresolved: ReadonlySet<OutlineItem>,
): PdfContents {
  const itemOf = new Map<string, OutlineItem>();
  const idOf = new Map<OutlineItem, string>();
  const convert = (items: readonly OutlineItem[], prefix: string): ContentsNode[] =>
    items.map((item, index) => {
      const id = `${prefix}${index}`;
      itemOf.set(id, item);
      idOf.set(item, id);
      return {
        id,
        label: item.title.trim() || item.url || PDF_LABELS.outlineUnavailable,
        disabled: !isOutlineItemEnabled(item) || unresolved.has(item),
        disabledHint: PDF_LABELS.outlineUnavailable,
        children: convert(item.items, `${id}.`),
      };
    });
  return { nodes: convert(outline, ''), itemOf, idOf };
}
