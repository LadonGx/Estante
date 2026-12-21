import type { Dispatch, SetStateAction } from 'react';

type StateTuple = [boolean, Dispatch<SetStateAction<boolean>>];

interface RegisterSwResult {
  needRefresh: StateTuple;
  offlineReady: StateTuple;
  updateServiceWorker: (reloadPage?: boolean) => Promise<void>;
}

/**
 * Test-only stand-in for the `virtual:pwa-register/react` module, which only exists in a Vite
 * build with `vite-plugin-pwa`. Vitest aliases to this file; tests that care about the hook
 * replace it with `vi.mock`.
 */
export function useRegisterSW(): RegisterSwResult {
  return {
    needRefresh: [false, () => undefined],
    offlineReady: [false, () => undefined],
    updateServiceWorker: () => Promise.resolve(),
  };
}
