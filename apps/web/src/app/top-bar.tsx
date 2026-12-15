import { NavLink, useNavigate } from 'react-router';
import type { ReactElement } from 'react';
import { NAV_LABELS, NAVIGATION_LABELS } from '../constants/labels';
import { Menu } from '../ui';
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
import styles from './top-bar.module.css';

function TopBarLink({ item }: { item: NavItem }): ReactElement {
  return (
    <NavLink to={item.to} end className={styles.link}>
      {item.label}
    </NavLink>
  );
}

export function TopBar(): ReactElement {
  const navigate = useNavigate();

  return (
    <header className={styles.bar}>
      <Logo />
      <nav aria-label={NAVIGATION_LABELS.main} className={styles.nav}>
        <TopBarLink item={LIBRARY_NAV_ITEM} />
        <div className={styles.read}>
          <Menu
            label={NAV_LABELS.read}
            items={KIND_ITEMS.map((kind) => ({
              id: kind.kind,
              label: kind.label,
              onSelect: () => {
                void navigate(kind.to);
              },
            }))}
          />
        </div>
        <TopBarLink item={NEW_NAV_ITEM} />
        <TopBarLink item={HISTORY_NAV_ITEM} />
        <TopBarLink item={IMPORT_NAV_ITEM} />
      </nav>
      <div className={styles.actions}>
        <SearchField className={styles.search} />
        <SettingsButton />
      </div>
    </header>
  );
}
