import { Link, NavLink } from 'react-router';
import type { ReactElement, ReactNode } from 'react';
import { NAV_LABELS, NAVIGATION_LABELS } from '../constants/labels';
import { IconBook, IconHistory, IconImport, IconLibrary, IconSparkle } from '../ui';
import { Logo } from './logo';
import {
  HISTORY_NAV_ITEM,
  IMPORT_NAV_ITEM,
  KIND_ITEMS,
  LIBRARY_NAV_ITEM,
  NEW_NAV_ITEM,
} from './nav-items';
import type { NavItem } from './nav-items';
import { SearchField } from './search-field';
import { SettingsButton } from './settings-button';
import styles from './sidebar.module.css';

function SidebarLink({ item, icon }: { item: NavItem; icon: ReactNode }): ReactElement {
  return (
    <NavLink to={item.to} end className={styles.link}>
      <span className={styles.icon}>{icon}</span>
      {item.label}
    </NavLink>
  );
}

export function Sidebar(): ReactElement {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.header}>
        <Logo />
        <SettingsButton />
      </div>
      <SearchField />
      <nav aria-label={NAVIGATION_LABELS.sidebar} className={styles.nav}>
        <SidebarLink item={LIBRARY_NAV_ITEM} icon={<IconLibrary />} />
        <div className={styles.group}>
          <span className={styles.groupLabel}>
            <span className={styles.icon}>
              <IconBook />
            </span>
            {NAV_LABELS.read}
          </span>
          <ul className={styles.subList}>
            {KIND_ITEMS.map((kind) => (
              <li key={kind.kind}>
                <Link to={kind.to} className={styles.subLink}>
                  {kind.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <SidebarLink item={NEW_NAV_ITEM} icon={<IconSparkle />} />
        <SidebarLink item={HISTORY_NAV_ITEM} icon={<IconHistory />} />
        <SidebarLink item={IMPORT_NAV_ITEM} icon={<IconImport />} />
      </nav>
    </aside>
  );
}
