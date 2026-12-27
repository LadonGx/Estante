import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import {
  DATABASE_LABELS,
  FEEDBACK_LABELS,
  PWA_LABELS,
  UNSUPPORTED_BROWSER_LABELS,
} from '../constants/labels';
import { appSettingsRepo, databaseRepo, type DatabaseStatus } from '../data/repos';
import { App, type DatabaseOpener } from './app';
import { mockViewport, waitForShell } from './test-utils';

const sw = vi.hoisted(() => ({
  needRefresh: false,
  updateServiceWorker: vi.fn<(reloadPage?: boolean) => Promise<void>>(),
}));

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [sw.needRefresh, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: sw.updateServiceWorker,
  }),
}));

interface FakeDatabase extends DatabaseOpener {
  open: ReturnType<typeof vi.fn<() => Promise<void>>>;
  setStatus: (next: DatabaseStatus) => void;
}

function createFakeDatabase(
  initialStatus: DatabaseStatus = 'opening',
  onOpen?: (setStatus: (next: DatabaseStatus) => void) => Promise<void> | void,
): FakeDatabase {
  let status: DatabaseStatus = initialStatus;
  const listeners = new Set<() => void>();

  const setStatus = (next: DatabaseStatus): void => {
    if (next === status) return;
    status = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const open = vi.fn<() => Promise<void>>(async () => {
    await onOpen?.(setStatus);
  });

  return {
    open,
    getStatus: () => status,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setStatus,
  };
}

function createDeferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockViewport(true);
  sw.needRefresh = false;
  sw.updateServiceWorker.mockReset();
  sw.updateServiceWorker.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders the router with the library at the root', async () => {
    sw.needRefresh = true;
    const db = createFakeDatabase('ready');

    render(<App checkOpfs={async () => true} database={db} initSettings={async () => {}} />);
    await waitForShell();

    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.getByText(PWA_LABELS.updateAvailable)).toBeInTheDocument();
  });

  it('opens the real database and creates the settings when nothing is injected', async () => {
    expect(databaseRepo.getStatus()).toBe('opening');

    render(<App checkOpfs={async () => true} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Biblioteca' }),
    ).toBeInTheDocument();
    expect(databaseRepo.getStatus()).toBe('ready');
    expect(await appSettingsRepo.get()).toMatchObject(DEFAULT_APP_SETTINGS);
  });

  it('shows only the pending screen while the OPFS check is unresolved', () => {
    sw.needRefresh = true;
    const { container } = render(
      <App checkOpfs={() => new Promise<boolean>(() => {})} database={createFakeDatabase()} />,
    );

    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText(UNSUPPORTED_BROWSER_LABELS.message)).not.toBeInTheDocument();
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();
  });

  it('shows only the unsupported notice when OPFS is unavailable', async () => {
    sw.needRefresh = true;
    const db = createFakeDatabase('opening');

    render(<App checkOpfs={async () => false} database={db} />);

    expect(await screen.findByText(UNSUPPORTED_BROWSER_LABELS.message)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Biblioteca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();
    expect(db.open).not.toHaveBeenCalled();
  });

  it('treats a rejected OPFS check as unsupported', async () => {
    render(
      <App
        checkOpfs={() => Promise.reject(new Error('OPFS unavailable'))}
        database={createFakeDatabase()}
      />,
    );

    expect(await screen.findByText(UNSUPPORTED_BROWSER_LABELS.message)).toBeInTheDocument();
  });

  it.each<DatabaseStatus>(['opening', 'blocked', 'ready', 'outdated', 'failed'])(
    'mounts the PWA update notice in state "%s" and Atualizar calls updateServiceWorker(true)',
    async (status) => {
      sw.needRefresh = true;
      const db = createFakeDatabase(status);
      const onReload = vi.fn();

      render(
        <App
          checkOpfs={async () => true}
          database={db}
          initSettings={async () => {}}
          onReload={onReload}
        />,
      );

      expect(await screen.findByText(PWA_LABELS.updateAvailable)).toBeInTheDocument();

      if (status === 'opening') {
        expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
        expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
      } else if (status === 'blocked') {
        const main = screen.getByRole('main');
        expect(
          within(main).getByRole('heading', { name: DATABASE_LABELS.blockedTitle }),
        ).toBeInTheDocument();
        expect(within(main).queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
      } else if (status === 'outdated') {
        const main = screen.getByRole('main');
        expect(
          within(main).getByRole('heading', { name: DATABASE_LABELS.outdatedTitle }),
        ).toBeInTheDocument();
        expect(
          within(main).getByRole('button', { name: DATABASE_LABELS.outdatedAction }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
      } else if (status === 'failed') {
        const main = screen.getByRole('main');
        expect(
          within(main).getByRole('heading', { name: DATABASE_LABELS.failedTitle }),
        ).toBeInTheDocument();
        expect(
          within(main).getByRole('button', { name: DATABASE_LABELS.failedAction }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();
      } else {
        await waitForShell();
        expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
      }

      fireEvent.click(screen.getByRole('button', { name: PWA_LABELS.update }));
      expect(sw.updateServiceWorker).toHaveBeenCalledTimes(1);
      expect(sw.updateServiceWorker).toHaveBeenCalledWith(true);
    },
  );

  it('recovers from blocked to ready without a reload', async () => {
    const onReload = vi.fn();
    const db = createFakeDatabase('opening', (setStatus) => {
      setStatus('blocked');
    });

    render(
      <App
        checkOpfs={async () => true}
        database={db}
        initSettings={async () => {}}
        onReload={onReload}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: DATABASE_LABELS.blockedTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();

    act(() => {
      db.setStatus('ready');
    });

    await waitForShell();
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(onReload).not.toHaveBeenCalled();
  });

  it('recovers from failed to ready on retry without a reload', async () => {
    const onReload = vi.fn();
    let attempts = 0;
    const db = createFakeDatabase('opening', (setStatus) => {
      attempts += 1;
      if (attempts === 1) {
        setStatus('failed');
      } else {
        setStatus('opening');
        setStatus('ready');
      }
    });

    render(
      <App
        checkOpfs={async () => true}
        database={db}
        initSettings={async () => {}}
        onReload={onReload}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: DATABASE_LABELS.failedTitle }),
    ).toBeInTheDocument();
    expect(db.open).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: DATABASE_LABELS.failedAction }));

    await waitForShell();
    expect(db.open).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(onReload).not.toHaveBeenCalled();
  });

  it('unmounts the router when ready transitions to outdated and Recarregar reloads', async () => {
    const onReload = vi.fn();
    const db = createFakeDatabase('ready');

    render(
      <App
        checkOpfs={async () => true}
        database={db}
        initSettings={async () => {}}
        onReload={onReload}
      />,
    );

    await waitForShell();
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();

    act(() => {
      db.setStatus('outdated');
    });

    expect(
      await screen.findByRole('heading', { name: DATABASE_LABELS.outdatedTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Biblioteca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: DATABASE_LABELS.outdatedAction }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('never remounts ToastProvider or PwaUpdatePrompt across status transitions', async () => {
    sw.needRefresh = true;
    const db = createFakeDatabase('opening');

    render(<App checkOpfs={async () => true} database={db} initSettings={async () => {}} />);

    const toastNode = await screen.findByText(PWA_LABELS.updateAvailable);

    act(() => db.setStatus('blocked'));
    expect(screen.getByRole('heading', { name: DATABASE_LABELS.blockedTitle })).toBeInTheDocument();
    expect(screen.getByText(PWA_LABELS.updateAvailable)).toBe(toastNode);

    act(() => db.setStatus('failed'));
    expect(screen.getByRole('heading', { name: DATABASE_LABELS.failedTitle })).toBeInTheDocument();
    expect(screen.getByText(PWA_LABELS.updateAvailable)).toBe(toastNode);

    act(() => db.setStatus('ready'));
    await waitForShell();
    expect(screen.getByText(PWA_LABELS.updateAvailable)).toBe(toastNode);

    // Dismissing the toast proves PwaUpdatePrompt does not remount and re-announce on outdated.
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.closeToast }));
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();

    act(() => db.setStatus('outdated'));
    expect(
      screen.getByRole('heading', { name: DATABASE_LABELS.outdatedTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByText(PWA_LABELS.updateAvailable)).not.toBeInTheDocument();
  });

  it('runs OPFS -> open -> initAppSettings -> router in order without double work in StrictMode', async () => {
    const calls: string[] = [];
    const opfsGate = createDeferred<boolean>();
    const openGate = createDeferred<void>();
    const settingsGate = createDeferred<void>();

    const checkOpfs = vi.fn(() => {
      calls.push('checkOpfs');
      return opfsGate.promise;
    });

    const db = createFakeDatabase('opening', async (setStatus) => {
      calls.push('open');
      await openGate.promise;
      setStatus('ready');
    });

    const initSettings = vi.fn(() => {
      calls.push('initAppSettings');
      return settingsGate.promise;
    });

    render(
      <StrictMode>
        <App checkOpfs={checkOpfs} database={db} initSettings={initSettings} />
      </StrictMode>,
    );

    expect(calls).toEqual(['checkOpfs']);
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    await act(async () => {
      opfsGate.resolve(true);
      await opfsGate.promise;
    });

    await waitFor(() => expect(db.open).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(['checkOpfs', 'open']);
    expect(initSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();

    await act(async () => {
      openGate.resolve();
      await openGate.promise;
    });

    await waitFor(() => expect(initSettings).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(['checkOpfs', 'open', 'initAppSettings']);
    // Router must still wait until initAppSettings settles.
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();

    await act(async () => {
      settingsGate.resolve();
      await settingsGate.promise;
    });

    await waitForShell();
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(checkOpfs).toHaveBeenCalledTimes(1);
    expect(db.open).toHaveBeenCalledTimes(1);
    expect(initSettings).toHaveBeenCalledTimes(1);
  });

  it('does not update state after unmount while OPFS or initAppSettings are pending', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const opfsGate = createDeferred<boolean>();
    const settingsGate = createDeferred<void>();

    const first = render(
      <StrictMode>
        <App checkOpfs={() => opfsGate.promise} database={createFakeDatabase()} />
      </StrictMode>,
    );
    first.unmount();

    await act(async () => {
      opfsGate.resolve(true);
      await opfsGate.promise;
    });

    const second = render(
      <StrictMode>
        <App
          checkOpfs={async () => true}
          database={createFakeDatabase('ready')}
          initSettings={() => settingsGate.promise}
        />
      </StrictMode>,
    );
    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument());
    second.unmount();

    await act(async () => {
      settingsGate.resolve();
      await settingsGate.promise;
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('logs when initAppSettings rejects and still mounts the router', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('settings failed');
    const db = createFakeDatabase('ready');

    render(
      <StrictMode>
        <App
          checkOpfs={async () => true}
          database={db}
          initSettings={() => Promise.reject(failure)}
        />
      </StrictMode>,
    );

    await waitForShell();
    expect(screen.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeInTheDocument();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Could not initialize settings', failure);
  });
});
