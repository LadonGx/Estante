import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { ImportPage } from '../features/import/import-page';
import { SettingsPage } from '../features/settings/settings-page';
import { AppLayout } from './app-layout';
import { HistoryPage } from './pages/history-page';
import { LibraryPage } from './pages/library-page';
import { NewPage } from './pages/new-page';
import { NotFoundPage } from './pages/not-found-page';
import { ReaderPage } from './pages/reader-page';
import { WorkPage } from './pages/work-page';
import { ReaderLayout } from './reader-layout';
import { ROUTES } from './routes';

/** Shared with tests, which mount them in a memory router. */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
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
    children: [{ path: ROUTES.reader, element: <ReaderPage /> }],
  },
];

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });
}
