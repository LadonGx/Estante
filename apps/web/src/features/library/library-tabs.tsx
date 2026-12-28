import { useMemo } from 'react';
import type { ReactElement } from 'react';
import type { Category } from '@estante/shared';
import { DESKTOP_QUERY, useMediaQuery } from '../../app/use-media-query';
import {
  KIND_LABELS,
  LIBRARY_LABELS,
  LIBRARY_TAB_LABELS,
  NAV_LABELS,
} from '../../constants/labels';
import { Button, Tabs, type TabItem } from '../../ui';
import type { LibraryTab } from './queries';
import styles from './library-tabs.module.css';

export function libraryTabToId(tab: LibraryTab): string {
  switch (tab.type) {
    case 'all':
      return 'all';
    case 'reading':
      return 'lendo';
    case 'completed':
      return 'concluidos';
    case 'kind':
      return tab.kind;
    case 'category':
      return tab.categoryId;
  }
}

/** The text of the pill, for the empty state of a tab. */
export function libraryTabName(tab: LibraryTab, categories: readonly Category[]): string {
  switch (tab.type) {
    case 'all':
      return LIBRARY_TAB_LABELS.all;
    case 'reading':
      return LIBRARY_TAB_LABELS.reading;
    case 'completed':
      return LIBRARY_TAB_LABELS.completed;
    case 'kind':
      return KIND_LABELS[tab.kind];
    case 'category':
      return categories.find((category) => category.id === tab.categoryId)?.name ?? '';
  }
}

export interface LibraryTabsProps {
  categories: Category[];
  activeTab: LibraryTab;
  onSelectTab: (tabId: string) => void;
  onManageCategories: () => void;
  idPrefix?: string;
}

export function LibraryTabs({
  categories,
  activeTab,
  onSelectTab,
  onManageCategories,
  idPrefix,
}: LibraryTabsProps): ReactElement {
  const isWide = useMediaQuery(DESKTOP_QUERY);
  const items = useMemo<TabItem[]>(
    () => [
      { id: 'all', label: LIBRARY_TAB_LABELS.all },
      { id: 'lendo', label: LIBRARY_TAB_LABELS.reading },
      { id: 'manga', label: KIND_LABELS.manga },
      { id: 'comic', label: KIND_LABELS.comic },
      { id: 'book', label: KIND_LABELS.book },
      { id: 'document', label: KIND_LABELS.document },
      { id: 'concluidos', label: LIBRARY_TAB_LABELS.completed },
      ...categories.map((category) => ({
        id: category.id,
        label: category.name,
      })),
    ],
    [categories],
  );

  return (
    <div className={styles.row}>
      <div className={styles.tabsTrack}>
        <Tabs
          items={items}
          value={libraryTabToId(activeTab)}
          onChange={onSelectTab}
          aria-label={NAV_LABELS.library}
          idPrefix={idPrefix}
        />
      </div>
      {isWide ? (
        <Button
          variant="ghost"
          className={styles.manageButton}
          onClick={onManageCategories}
          title={LIBRARY_LABELS.manageCategories}
        >
          {LIBRARY_LABELS.manageCategories}
        </Button>
      ) : null}
    </div>
  );
}
