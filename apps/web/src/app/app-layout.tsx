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
  const { sidebar, ready } = useSidebarSetting();

  // On desktop the shell depends on the saved sidebar preference: render nothing (the page
  // background is already themed) until it is known, instead of showing the top bar and then
  // swapping it for the sidebar. Mobile ignores the preference and renders immediately.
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
          <Outlet />
        </div>
      </main>
      {variant === 'mobile' ? <BottomNav /> : null}
    </div>
  );
}
