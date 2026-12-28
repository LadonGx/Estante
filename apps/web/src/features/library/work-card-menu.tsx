import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { displayCoverKey } from '@estante/shared';
import { WORK_MENU_LABELS } from '../../constants/labels';
import { IconCheck, IconClose, IconInfo, Menu, type MenuItem } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import { IconBookmark, IconMoreVertical } from './library-icons';
import type { LibraryEntry } from './queries';

/** Every callback must be stable: the cards are memoized. */
export interface WorkActions {
  onOpenCategories: (entry: LibraryEntry) => void;
  onToggleRead: (entry: LibraryEntry, markAsRead: boolean) => void;
  onShowDetails: (entry: LibraryEntry) => void;
  onRequestDelete: (entry: LibraryEntry) => void;
}

export interface WorkCardMenuProps extends WorkActions {
  entry: LibraryEntry;
}

export function getReadToggleLabel(entry: Pick<LibraryEntry, 'unreadCount'>): string {
  return entry.unreadCount > 0 ? WORK_MENU_LABELS.markWorkRead : WORK_MENU_LABELS.markWorkUnread;
}

export function WorkCardMenu({
  entry,
  onOpenCategories,
  onToggleRead,
  onShowDetails,
  onRequestDelete,
}: WorkCardMenuProps): ReactElement {
  const items = useMemo<MenuItem[]>(
    () => [
      {
        id: 'read-toggle',
        label: getReadToggleLabel(entry),
        icon: <IconCheck size={18} />,
        onSelect: () => onToggleRead(entry, entry.unreadCount > 0),
      },
      {
        id: 'categories',
        label: WORK_MENU_LABELS.workCategories,
        icon: <IconBookmark size={18} />,
        onSelect: () => onOpenCategories(entry),
      },
      {
        id: 'details',
        label: WORK_MENU_LABELS.fileDetails,
        icon: <IconInfo size={18} />,
        onSelect: () => onShowDetails(entry),
      },
      {
        id: 'remove',
        label: WORK_MENU_LABELS.removeWork,
        icon: <IconClose size={18} />,
        danger: true,
        separatorBefore: true,
        onSelect: () => onRequestDelete(entry),
      },
    ],
    [entry, onOpenCategories, onToggleRead, onShowDetails, onRequestDelete],
  );

  const { work } = entry;
  return (
    <Menu
      label={WORK_MENU_LABELS.menuOf(work.title)}
      triggerIcon={<IconMoreVertical size={18} />}
      align="end"
      items={items}
      sheet={{
        title: work.title,
        subtitle: work.authors.join(', '),
        // Mounted, and its cover read, only while the sheet is open.
        media: <WorkCover coverKey={displayCoverKey(work)} title={work.title} size="sm" />,
      }}
    />
  );
}
