export interface StoredSetting<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
}

interface StoredSettingOptions<T> {
  key: string;
  defaultValue: T;
  /** Returns `undefined` for a missing or invalid raw value. */
  parse(raw: string): T | undefined;
  serialize(value: T): string;
}

/**
 * A non-sensitive UI preference kept in `localStorage`.
 * Storage failures (private mode, quota, disabled) never throw: reads fall back
 * to the default and a failed write keeps the value in memory for this session.
 */
export function createStoredSetting<T>({
  key,
  defaultValue,
  parse,
  serialize,
}: StoredSettingOptions<T>): StoredSetting<T> {
  const listeners = new Set<() => void>();
  let memory: { value: T } | null = null;

  function notify(): void {
    listeners.forEach((listener) => listener());
  }

  function get(): T {
    if (memory) return memory.value;
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? defaultValue : (parse(raw) ?? defaultValue);
    } catch {
      return defaultValue;
    }
  }

  function set(value: T): void {
    try {
      window.localStorage.setItem(key, serialize(value));
      memory = null;
    } catch {
      memory = { value };
    }
    notify();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    function handleStorage(event: StorageEvent): void {
      if (event.key === key || event.key === null) listener();
    }
    window.addEventListener('storage', handleStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', handleStorage);
    };
  }

  return { get, set, subscribe };
}
