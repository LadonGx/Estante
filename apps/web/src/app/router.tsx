import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { HistoryPage } from '../features/history/history-page';
import { ImportPage } from '../features/import/import-page';
import { LibraryPage } from '../features/library/library-page';
import { NewPage } from '../features/new/new-page';
import { SettingsPage } from '../features/settings/settings-page';
import { AppErrorFallback } from './app-error-boundary';
import { AppLayout } from './app-layout';
import { NotFoundPage } from './pages/not-found-page';
import { ReaderRoute } from '../features/reader/reader-route';
import { WorkPage } from '../features/work/work-page';
import { ReaderLayout } from './reader-layout';
import { ROUTES } from './routes';

/** Shared with tests, which mount them in a memory router. */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    errorElement: <AppErrorFallback />,
    children: [
      { path: ROUTES.library, element: <LibraryPage /> },
      { path: ROUTES.new, element: <NewPage /> },
      { path: ROUTES.history, element: <HistoryPage /> },
      { path: ROUTES.import, element: <ImportPage /> },
      { path: ROUTES.work, element: <WorkPage /> },
      { path: ROUTES.settings, element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    element: <ReaderLayout />,
    errorElement: <AppErrorFallback />,
    children: [{ path: ROUTES.reader, element: <ReaderRoute /> }],
  },
];

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });
}
