import { NavLink } from 'react-router';
import type { ReactElement } from 'react';
import { NAVIGATION_LABELS } from '../constants/labels';
import { IconHistory, IconLibrary, IconSparkle } from '../ui';
import { IconPlus } from './nav-icons';
import { BOTTOM_NAV_ITEMS } from './nav-items';
import type { NavItem } from './nav-items';
import styles from './bottom-nav.module.css';

const ICONS: Record<NavItem['id'], ReactElement> = {
  library: <IconLibrary />,
  new: <IconSparkle />,
  history: <IconHistory />,
  import: <IconPlus />,
};

export function BottomNav(): ReactElement {
  return (
    <nav aria-label={NAVIGATION_LABELS.bottom} className={styles.nav}>
      {BOTTOM_NAV_ITEMS.map((item) => (
        <NavLink key={item.id} to={item.to} end className={styles.link}>
          {ICONS[item.id]}
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
