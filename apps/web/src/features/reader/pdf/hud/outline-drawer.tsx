import { useEffect, useRef } from 'react';
import type { ReactElement, RefObject } from 'react';
import { EPUB_LABELS, PDF_LABELS } from '../../../../constants/labels';
import { ReaderSheet } from '../../visual/hud/reader-sheet';
import { isOutlineItemEnabled } from '../outline';
import type { OutlineItem } from '../types';
import styles from './outline-drawer.module.css';

export interface OutlineDrawerProps {
  items: OutlineItem[];
  currentOutlineItem: OutlineItem | null;
  unresolvedOutline: ReadonlySet<OutlineItem>;
  isDesktop: boolean;
  onOutlineSelect: (item: OutlineItem) => void;
  onClose: () => void;
}

interface OutlineListProps {
  items: OutlineItem[];
  currentOutlineItem: OutlineItem | null;
  unresolvedOutline: ReadonlySet<OutlineItem>;
  currentButtonRef: RefObject<HTMLButtonElement | null>;
  depth: number;
  onOutlineSelect: (item: OutlineItem) => void;
}

function OutlineList({
  items,
  currentOutlineItem,
  unresolvedOutline,
  currentButtonRef,
  depth,
  onOutlineSelect,
}: OutlineListProps): ReactElement {
  return (
    <ul className={depth === 0 ? styles.list : styles.sublist}>
      {items.map((item, index) => {
        const isCurrent = currentOutlineItem !== null && item === currentOutlineItem;
        const isDisabled = !isOutlineItemEnabled(item) || unresolvedOutline.has(item);
        const label = item.title.trim() || item.url || PDF_LABELS.outlineUnavailable;
        const hasChildren = item.items.length > 0;

        const buttonClasses = [
          styles.item,
          isCurrent ? styles.current : '',
          isDisabled ? styles.disabled : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <li key={`${depth}-${index}-${item.title}`} className={styles.row}>
            <button
              ref={isCurrent ? currentButtonRef : undefined}
              type="button"
              className={buttonClasses}
              disabled={isDisabled}
              aria-disabled={isDisabled ? 'true' : undefined}
              title={isDisabled ? PDF_LABELS.outlineUnavailable : undefined}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={isDisabled ? undefined : () => onOutlineSelect(item)}
            >
              <span className={styles.label}>{label}</span>
            </button>

            {hasChildren ? (
              <OutlineList
                items={item.items}
                currentOutlineItem={currentOutlineItem}
                unresolvedOutline={unresolvedOutline}
                currentButtonRef={currentButtonRef}
                depth={depth + 1}
                onOutlineSelect={onOutlineSelect}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function OutlineDrawer({
  items,
  currentOutlineItem,
  unresolvedOutline,
  isDesktop,
  onOutlineSelect,
  onClose,
}: OutlineDrawerProps): ReactElement {
  const currentButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const current = currentButtonRef.current;
    if (current && typeof current.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest' });
    }
  }, []);

  return (
    <ReaderSheet title={EPUB_LABELS.toc} isDesktop={isDesktop} onClose={onClose}>
      <nav aria-label={EPUB_LABELS.toc}>
        <OutlineList
          items={items}
          currentOutlineItem={currentOutlineItem}
          unresolvedOutline={unresolvedOutline}
          currentButtonRef={currentButtonRef}
          depth={0}
          onOutlineSelect={onOutlineSelect}
        />
      </nav>
    </ReaderSheet>
  );
}
