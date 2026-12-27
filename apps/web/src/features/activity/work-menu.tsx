import type { ReactElement } from 'react';
import type { Work } from '@estante/shared';
import { WORK_MENU_LABELS } from '../../constants/labels';
import { Menu, type MenuItem } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import { IconMoreVertical } from '../library/library-icons';

export interface ActivityRowMenuProps {
  work: Work;
  coverKey: string | null;
  items: MenuItem[];
}

/** The ⋮ of an activity row: popover on desktop, sheet with work header on narrow windows. */
export function ActivityRowMenu({ work, coverKey, items }: ActivityRowMenuProps): ReactElement {
  return (
    <Menu
      label={WORK_MENU_LABELS.menuOf(work.title)}
      align="end"
      triggerIcon={<IconMoreVertical size={18} />}
      items={items}
      sheet={{
        title: work.title,
        subtitle: work.authors.join(', ') || undefined,
        media: <WorkCover coverKey={coverKey} title={work.title} size="sm" />,
      }}
    />
  );
}
