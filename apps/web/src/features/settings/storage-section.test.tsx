import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileStore, FileStoreUsage } from '../../data/file-store';
import { FEEDBACK_LABELS, SETTINGS_LABELS, SETTINGS_SECTION_LABELS } from '../../constants/labels';
import { ToastProvider } from '../../ui';
import { formatSize } from '../work/format-size';
import { readStorageInfo, StorageSection } from './storage-section';

function renderStorage(store: FileStore, storage: StorageManager) {
  return render(
    <MemoryRouter initialEntries={['/configuracoes']}>
      <ToastProvider>
        <StorageSection store={store} storage={storage} />
      </ToastProvider>
    </MemoryRouter>,
  );
}

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;

function createStore(usage: () => Promise<FileStoreUsage>) {
  const usageMock = vi.fn(usage);
  const store: FileStore = {
    put: async () => undefined,
    get: async () => {
      throw new Error('unused in this test');
    },
    delete: async () => undefined,
    usage: usageMock,
  };
  return { store, usage: usageMock };
}

function storageDouble(overrides: {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}): StorageManager {
  return overrides as unknown as StorageManager;
}

describe('readStorageInfo', () => {
  it('reads usage and the quota', async () => {
    const { store } = createStore(async () => ({
      usedBytes: 812 * MB,
      quotaBytes: 120 * GB,
    }));

    await expect(readStorageInfo(store, storageDouble({}))).resolves.toEqual({
      usedBytes: 812 * MB,
      quotaBytes: 120 * GB,
      persisted: null,
      canRequest: false,
    });
  });

  it('reports a null quota when the browser does not provide one', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));

    await expect(readStorageInfo(store)).resolves.toEqual({
      usedBytes: 812 * MB,
      quotaBytes: null,
      persisted: null,
      canRequest: false,
    });
  });

  it('reports persisted storage and does not offer to request it', async () => {
    const { store } = createStore(async () => ({ usedBytes: 1, quotaBytes: null }));

    const info = await readStorageInfo(
      store,
      storageDouble({ persisted: async () => true, persist: async () => true }),
    );

    expect(info.persisted).toBe(true);
    expect(info.canRequest).toBe(false);
  });

  it('reports not persisted storage and offers to request it', async () => {
    const { store } = createStore(async () => ({ usedBytes: 1, quotaBytes: null }));

    const info = await readStorageInfo(
      store,
      storageDouble({ persisted: async () => false, persist: async () => true }),
    );

    expect(info.persisted).toBe(false);
    expect(info.canRequest).toBe(true);
  });

  it('treats a missing persisted() as unknown', async () => {
    const { store } = createStore(async () => ({ usedBytes: 1, quotaBytes: null }));

    const info = await readStorageInfo(store, storageDouble({ persist: async () => true }));

    expect(info.persisted).toBeNull();
    expect(info.canRequest).toBe(false);
  });

  it('does not offer persistence when persist() is missing', async () => {
    const { store } = createStore(async () => ({ usedBytes: 1, quotaBytes: null }));

    const info = await readStorageInfo(store, storageDouble({ persisted: async () => false }));

    expect(info.persisted).toBe(false);
    expect(info.canRequest).toBe(false);
  });

  it('still reports the usage when persisted() rejects', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: 120 * GB }));

    const info = await readStorageInfo(
      store,
      storageDouble({
        persisted: () => Promise.reject(new DOMException('denied', 'SecurityError')),
        persist: async () => true,
      }),
    );

    expect(info).toEqual({
      usedBytes: 812 * MB,
      quotaBytes: 120 * GB,
      persisted: null,
      canRequest: false,
    });
  });

  it('does not throw without a StorageManager', async () => {
    const { store } = createStore(async () => ({ usedBytes: 1, quotaBytes: null }));

    await expect(readStorageInfo(store)).resolves.toEqual({
      usedBytes: 1,
      quotaBytes: null,
      persisted: null,
      canRequest: false,
    });
  });
});

describe('StorageSection', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
  });

  it('shows the usage and a progress bar when there is a quota', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: 120 * GB }));

    renderStorage(store, storageDouble({}));

    expect(await screen.findByText(SETTINGS_LABELS.used(formatSize(812 * MB)))).toBeInTheDocument();
    expect(screen.getByText(SETTINGS_LABELS.ofQuota(formatSize(120 * GB)))).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: SETTINGS_SECTION_LABELS.usageBar }),
    ).toBeInTheDocument();
  });

  it('shows only the usage without a quota', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));

    renderStorage(store, storageDouble({}));

    expect(await screen.findByText(SETTINGS_LABELS.used(formatSize(812 * MB)))).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows the label without a number before the first read resolves', () => {
    const { store } = createStore(() => new Promise<FileStoreUsage>(() => {}));

    renderStorage(store, storageDouble({}));

    expect(screen.getByText(SETTINGS_SECTION_LABELS.storageUsed)).toBeInTheDocument();
    expect(screen.queryByText('0 B')).not.toBeInTheDocument();
  });

  it('shows the free space sentence with a link to the Library', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));

    renderStorage(store, storageDouble({}));

    expect(await screen.findByText(/Para liberar espaço, remova obras na/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: SETTINGS_LABELS.freeSpaceLink });
    expect(link).toHaveAttribute('href', '/');
    expect(screen.getByRole('region', { name: SETTINGS_SECTION_LABELS.storage })).toHaveTextContent(
      `${SETTINGS_LABELS.freeSpaceBefore}${SETTINGS_LABELS.freeSpaceLink}${SETTINGS_LABELS.freeSpaceAfter}`,
    );
  });

  it('shows the protected state without asking the browser again', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));
    const persist = vi.fn(async () => true);
    const storage = storageDouble({ persisted: async () => true, persist });

    renderStorage(store, storage);

    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persisted)).toBeInTheDocument();
    expect(screen.getByText(SETTINGS_LABELS.protectFiles)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: SETTINGS_LABELS.protectFiles }),
    ).not.toBeInTheDocument();
    expect(persist).not.toHaveBeenCalled();
  });

  it('offers to protect the files and re-reads the state', async () => {
    let persisted = false;
    const { store, usage } = createStore(async () => ({
      usedBytes: 812 * MB,
      quotaBytes: null,
    }));
    const persist = vi.fn(async () => {
      persisted = true;
      return true;
    });
    const storage = storageDouble({ persisted: async () => persisted, persist });

    renderStorage(store, storage);

    expect(await screen.findByText(SETTINGS_LABELS.protectFilesHint)).toBeInTheDocument();
    expect(screen.getByText(SETTINGS_LABELS.protectFiles)).toBeInTheDocument();
    const protect = screen.getByRole('button', { name: SETTINGS_LABELS.protectFiles });
    expect(protect).toHaveAccessibleName(SETTINGS_LABELS.protectFiles);
    expect(protect).toHaveAccessibleDescription(SETTINGS_LABELS.protectFilesHint);
    fireEvent.click(protect);

    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persisted)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: SETTINGS_LABELS.protectFiles }),
    ).not.toBeInTheDocument();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(usage).toHaveBeenCalledTimes(2);
  });

  it('keeps the button, shows a hint, and shows no error toast when persistence is refused', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));
    const persist = vi.fn(async () => false);
    const storage = storageDouble({ persisted: async () => false, persist });

    renderStorage(store, storage);

    const protect = await screen.findByRole('button', { name: SETTINGS_LABELS.protectFiles });
    fireEvent.click(protect);

    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persistRefused)).toBeInTheDocument();
    expect(screen.getByText(SETTINGS_LABELS.protectFilesHint)).toBeInTheDocument();
    expect(protect).toHaveAccessibleName(SETTINGS_LABELS.protectFiles);
    expect(protect).toHaveAccessibleDescription(
      `${SETTINGS_LABELS.protectFilesHint} ${SETTINGS_SECTION_LABELS.persistRefused}`,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.persistFailed)).not.toBeInTheDocument();
  });

  it('drops the refusal hint once persistence is granted elsewhere', async () => {
    let persisted = false;
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));
    const storage = storageDouble({
      persisted: async () => persisted,
      persist: async () => false,
    });

    renderStorage(store, storage);
    fireEvent.click(await screen.findByRole('button', { name: SETTINGS_LABELS.protectFiles }));
    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persistRefused)).toBeInTheDocument();

    // The user installs the app (or allows it in the site settings) and comes back to the tab.
    persisted = true;
    document.dispatchEvent(new Event('visibilitychange'));

    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persisted)).toBeInTheDocument();
    expect(screen.queryByText(SETTINGS_SECTION_LABELS.persistRefused)).not.toBeInTheDocument();
  });

  it('marks the button busy and asks the browser only once while a request is pending', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));
    let resolvePersist: (granted: boolean) => void = () => undefined;
    const persist = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolvePersist = resolve;
        }),
    );
    const storage = storageDouble({ persisted: async () => false, persist });

    renderStorage(store, storage);
    const button = await screen.findByRole('button', { name: SETTINGS_LABELS.protectFiles });
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(persist).toHaveBeenCalledTimes(1);

    resolvePersist(false);
    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persistRefused)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SETTINGS_LABELS.protectFiles })).not.toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('shows a retryable error toast when persist() rejects and succeeds on retry', async () => {
    let persisted = false;
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));
    const persist = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('storage error'))
      .mockImplementationOnce(async () => {
        persisted = true;
        return true;
      });
    const storage = storageDouble({ persisted: async () => persisted, persist });

    renderStorage(store, storage);
    fireEvent.click(await screen.findByRole('button', { name: SETTINGS_LABELS.protectFiles }));

    expect(await screen.findByText(FEEDBACK_LABELS.persistFailed)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    expect(await screen.findByText(SETTINGS_SECTION_LABELS.persisted)).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.persistFailed)).not.toBeInTheDocument();
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it('retries persist() from the error toast even after StorageSection unmounts', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));
    const persist = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('storage error'))
      .mockResolvedValueOnce(true);
    const storage = storageDouble({ persisted: async () => false, persist });

    const { rerender } = render(
      <MemoryRouter initialEntries={['/configuracoes']}>
        <ToastProvider>
          <StorageSection store={store} storage={storage} />
        </ToastProvider>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: SETTINGS_LABELS.protectFiles }));
    expect(await screen.findByText(FEEDBACK_LABELS.persistFailed)).toBeInTheDocument();

    rerender(
      <MemoryRouter initialEntries={['/configuracoes']}>
        <ToastProvider>
          <div />
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(FEEDBACK_LABELS.persistFailed)).not.toBeInTheDocument();
  });

  it('re-reads the usage when the page becomes visible again', async () => {
    let usedBytes = 100 * MB;
    const { store } = createStore(async () => ({ usedBytes, quotaBytes: null }));

    renderStorage(store, storageDouble({}));
    expect(await screen.findByText(SETTINGS_LABELS.used(formatSize(100 * MB)))).toBeInTheDocument();

    usedBytes = 200 * MB;
    document.dispatchEvent(new Event('visibilitychange'));

    expect(await screen.findByText(SETTINGS_LABELS.used(formatSize(200 * MB)))).toBeInTheDocument();
  });

  it('shows only the usage on Tier 2 browsers without persistence APIs', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));

    renderStorage(store, storageDouble({}));

    expect(await screen.findByText(SETTINGS_LABELS.used(formatSize(812 * MB)))).toBeInTheDocument();
    expect(screen.queryByText(SETTINGS_SECTION_LABELS.persisted)).not.toBeInTheDocument();
    expect(screen.queryByText(SETTINGS_SECTION_LABELS.notPersisted)).not.toBeInTheDocument();
    expect(screen.queryByText(SETTINGS_LABELS.protectFiles)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: SETTINGS_LABELS.protectFiles }),
    ).not.toBeInTheDocument();
  });

  it('says the browser may delete the files when persist() is missing', async () => {
    const { store } = createStore(async () => ({ usedBytes: 812 * MB, quotaBytes: null }));

    renderStorage(store, storageDouble({ persisted: async () => false }));

    expect(await screen.findByText(SETTINGS_SECTION_LABELS.notPersisted)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: SETTINGS_LABELS.protectFiles }),
    ).not.toBeInTheDocument();
  });
});
