import { NavLink } from 'react-router';
import type { ReactElement, ReactNode } from 'react';
import { NAV_LABELS, NAVIGATION_LABELS } from '../constants/labels';
import { IconHistory, IconLibrary, IconSettings, IconSparkle } from '../ui';
import { Logo } from './logo';
import { IconPlus } from './nav-icons';
import { BOTTOM_NAV_ITEMS } from './nav-items';
import type { NavItem } from './nav-items';
import { ROUTES } from './routes';
import styles from './sidebar.module.css';

const ICONS: Record<NavItem['id'], ReactNode> = {
  library: <IconLibrary />,
  new: <IconSparkle />,
  history: <IconHistory />,
  import: <IconPlus />,
};

function SidebarLink({
  to,
  label,
  icon,
}: {
  to: string;
  label: string;
  icon: ReactNode;
}): ReactElement {
  return (
    <NavLink to={to} end className={styles.link}>
      <span className={styles.icon}>{icon}</span>
      <span>{label}</span>
    </NavLink>
  );
}

export function Sidebar(): ReactElement {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.header}>
        <Logo />
      </div>
      <nav aria-label={NAVIGATION_LABELS.sidebar} className={styles.nav}>
        <div className={styles.primary}>
          {BOTTOM_NAV_ITEMS.map((item) => (
            <SidebarLink key={item.id} to={item.to} label={item.label} icon={ICONS[item.id]} />
          ))}
        </div>
        <div className={styles.footer}>
          <SidebarLink to={ROUTES.settings} label={NAV_LABELS.settings} icon={<IconSettings />} />
        </div>
      </nav>
    </aside>
  );
}
