import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { workPath } from '../../app/routes';
import { WORK_MENU_LABELS } from '../../constants/labels';
import { Menu, type MenuItem } from '../../ui';
import { IconMoreVertical } from './library-icons';
import type { LibraryEntry } from './queries';

export interface WorkCardMenuProps {
  entry: LibraryEntry;
  onOpenCategories: (entry: LibraryEntry) => void;
  onToggleRead: (entry: LibraryEntry, markAsRead: boolean) => void;
  onRequestDelete: (entry: LibraryEntry) => void;
}

export function getReadToggleLabel(entry: Pick<LibraryEntry, 'fileCount' | 'unreadCount'>): string {
  const hasUnread = entry.unreadCount > 0;
  if (entry.fileCount >= 2) {
    return hasUnread ? WORK_MENU_LABELS.markAllRead : WORK_MENU_LABELS.markAllUnread;
  }
  return hasUnread ? WORK_MENU_LABELS.markRead : WORK_MENU_LABELS.markUnread;
}

export function WorkCardMenu({
  entry,
  onOpenCategories,
  onToggleRead,
  onRequestDelete,
}: WorkCardMenuProps): ReactElement {
  const navigate = useNavigate();

  const items = useMemo<MenuItem[]>(() => {
    const hasUnread = entry.unreadCount > 0;
    return [
      {
        id: 'open',
        label: WORK_MENU_LABELS.open,
        onSelect: () => {
          void navigate(workPath(entry.work.id));
        },
      },
      {
        id: 'categories',
        label: WORK_MENU_LABELS.categories,
        onSelect: () => onOpenCategories(entry),
      },
      {
        id: 'read-toggle',
        label: getReadToggleLabel(entry),
        onSelect: () => onToggleRead(entry, hasUnread),
      },
      {
        id: 'delete',
        label: WORK_MENU_LABELS.delete,
        danger: true,
        onSelect: () => onRequestDelete(entry),
      },
    ];
  }, [entry, navigate, onOpenCategories, onToggleRead, onRequestDelete]);

  return (
    <Menu
      label={WORK_MENU_LABELS.menu}
      triggerIcon={<IconMoreVertical size={18} />}
      align="end"
      items={items}
    />
  );
}
