import { NavLink } from 'react-router';
import type { ReactElement } from 'react';
import { NAV_LABELS, NAVIGATION_LABELS } from '../constants/labels';
import actionStyles from './action-button.module.css';
import { Logo } from './logo';
import { IconPlus } from './nav-icons';
import { TOP_BAR_NAV_ITEMS } from './nav-items';
import type { NavItem } from './nav-items';
import { ROUTES } from './routes';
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
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <div className={styles.left}>
          <Logo />
          <nav aria-label={NAVIGATION_LABELS.main} className={styles.nav}>
            {TOP_BAR_NAV_ITEMS.map((item) => (
              <TopBarLink key={item.id} item={item} />
            ))}
          </nav>
        </div>
        <div className={styles.searchSlot}>
          <SearchField className={styles.search} />
        </div>
        <div className={styles.actions}>
          <NavLink
            to={ROUTES.import}
            end
            aria-label={NAV_LABELS.import}
            title={NAV_LABELS.import}
            className={actionStyles.actionButton}
          >
            <IconPlus />
          </NavLink>
          <SettingsButton />
        </div>
      </div>
    </header>
  );
}
