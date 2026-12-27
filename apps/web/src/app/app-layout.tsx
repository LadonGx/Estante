import { Outlet } from 'react-router';
import type { ReactElement } from 'react';
import { useSidebarSetting } from '../features/settings/sidebar-setting';
import { BottomNav } from './bottom-nav';
import { MobileHeader } from './mobile-header';
import { SearchField } from './search-field';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';
import { DESKTOP_QUERY, useMediaQuery } from './use-media-query';
import styles from './app-layout.module.css';

type ShellVariant = 'topbar' | 'sidebar' | 'mobile';

/** Single layout route: navigation stays mounted while `<Outlet />` swaps pages. */
export function AppLayout(): ReactElement {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const { sidebar, ready } = useSidebarSetting();

  // Normal startup runs `initAppSettings()` before the router mounts, so `useAppSettings()`
  // returns the cached row on the first render and `ready` is already true. Keep this guard for
  // the fallback case where settings were not cached yet (e.g. if `initAppSettings()` failed), so
  // desktop never swaps the top bar for the sidebar.
  if (isDesktop && !ready) {
    return <div className={styles.root} aria-busy="true" />;
  }

  const variant: ShellVariant = !isDesktop ? 'mobile' : sidebar ? 'sidebar' : 'topbar';

  return (
    <div className={`${styles.root} ${styles[variant]}`}>
      {variant === 'topbar' ? <TopBar /> : null}
      {variant === 'sidebar' ? <Sidebar /> : null}
      {variant === 'mobile' ? <MobileHeader /> : null}
      <main className={styles.main}>
        <div className={styles.content}>
          {variant === 'sidebar' ? (
            <div className={styles.sidebarSearch}>
              <SearchField className={styles.sidebarSearchField} />
            </div>
          ) : null}
          <Outlet />
        </div>
      </main>
      {variant === 'mobile' ? <BottomNav /> : null}
    </div>
  );
}
