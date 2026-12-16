import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/app';
import { initAppSettings } from './data/app-settings-init';
import './styles/global.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

// Creates the settings row (migrating feature 02's localStorage values); the first render does not wait for it.
initAppSettings().catch((error: unknown) => console.error('Could not initialize settings', error));

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
