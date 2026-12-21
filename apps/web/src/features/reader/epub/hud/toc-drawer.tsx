import { useEffect, useRef } from 'react';
import type { ReactElement, RefObject } from 'react';
import { EPUB_LABELS } from '../../../../constants/labels';
import { ReaderSheet } from '../../visual/hud/reader-sheet';
import type { EpubTocItem } from '../types';
import styles from './toc-drawer.module.css';

export interface TocDrawerProps {
  toc: EpubTocItem[];
  currentTocHref: string | null;
  isDesktop: boolean;
  onSelect: (href: string) => void;
  onClose: () => void;
}

interface TocListProps {
  items: EpubTocItem[];
  currentTocHref: string | null;
  currentButtonRef: RefObject<HTMLButtonElement | null>;
  depth: number;
  onItemSelect: (href: string) => void;
}

function TocList({
  items,
  currentTocHref,
  currentButtonRef,
  depth,
  onItemSelect,
}: TocListProps): ReactElement {
  return (
    <ol className={depth === 0 ? styles.list : styles.sublist}>
      {items.map((item, index) => {
        const isCurrent = currentTocHref !== null && item.href === currentTocHref;
        const label = item.label.trim() || item.href;
        const hasSubitems = Boolean(item.subitems && item.subitems.length > 0);

        return (
          <li key={`${item.href}-${index}`} className={styles.row}>
            <button
              ref={isCurrent ? currentButtonRef : undefined}
              type="button"
              className={isCurrent ? `${styles.item} ${styles.current}` : styles.item}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={() => onItemSelect(item.href)}
            >
              <span className={styles.label}>{label}</span>
            </button>

            {hasSubitems && item.subitems ? (
              <TocList
                items={item.subitems}
                currentTocHref={currentTocHref}
                currentButtonRef={currentButtonRef}
                depth={depth + 1}
                onItemSelect={onItemSelect}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function TocDrawer({
  toc,
  currentTocHref,
  isDesktop,
  onSelect,
  onClose,
}: TocDrawerProps): ReactElement {
  const currentButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const current = currentButtonRef.current;
    if (current && typeof current.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest' });
    }
  }, []);

  function handleItemSelect(href: string): void {
    onSelect(href);
    onClose();
  }

  return (
    <ReaderSheet title={EPUB_LABELS.toc} isDesktop={isDesktop} onClose={onClose}>
      {toc.length === 0 ? (
        <p className={styles.empty}>{EPUB_LABELS.emptyToc}</p>
      ) : (
        <nav aria-label={EPUB_LABELS.toc}>
          <TocList
            items={toc}
            currentTocHref={currentTocHref}
            currentButtonRef={currentButtonRef}
            depth={0}
            onItemSelect={handleItemSelect}
          />
        </nav>
      )}
    </ReaderSheet>
  );
}
