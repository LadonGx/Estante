import { RouterProvider } from 'react-router';
import type { ReactElement } from 'react';
import { ToastProvider } from '../ui';
import { createAppRouter } from './router';

const router = createAppRouter();

export function App(): ReactElement {
  return (
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  );
}
