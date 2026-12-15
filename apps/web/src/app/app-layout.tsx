import { Outlet } from 'react-router';
import type { ReactElement } from 'react';
import { useSidebarSetting } from '../features/settings/sidebar-setting';
import { BottomNav } from './bottom-nav';
import { MobileHeader } from './mobile-header';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';
import { DESKTOP_QUERY, useMediaQuery } from './use-media-query';
import styles from './app-layout.module.css';

type ShellVariant = 'topbar' | 'sidebar' | 'mobile';

/** Single layout route: navigation stays mounted while `<Outlet />` swaps pages. */
export function AppLayout(): ReactElement {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const { sidebar } = useSidebarSetting();
  const variant: ShellVariant = !isDesktop ? 'mobile' : sidebar ? 'sidebar' : 'topbar';

  return (
    <div className={`${styles.root} ${styles[variant]}`}>
      {variant === 'topbar' ? <TopBar /> : null}
      {variant === 'sidebar' ? <Sidebar /> : null}
      {variant === 'mobile' ? <MobileHeader /> : null}
      <main className={styles.main}>
        <div className={styles.content}>
          <Outlet />
        </div>
      </main>
      {variant === 'mobile' ? <BottomNav /> : null}
    </div>
  );
}
