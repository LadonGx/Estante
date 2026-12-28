import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(async () => {
  cleanup();
  // Imported here, not at the top: a setup import would be cached before a test file's mocks.
  const { resetAppSettingsCacheForTests } = await import('./data/repos/app-settings-repo');
  resetAppSettingsCacheForTests();
});
