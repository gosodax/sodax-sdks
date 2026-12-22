/**
 * A localStorage flag that survives browser restarts, unlike wagmi's `cookieStorage`, whose cookies have no expiry.
 * Never throws: storage can be missing (SSR) or blocked (Safari private mode).
 */
export function createStoredFlag(key: string) {
  return {
    read: () => withStorage(storage => storage.getItem(key) === '1', false),
    write: () => withStorage(storage => storage.setItem(key, '1'), undefined),
    clear: () => withStorage(storage => storage.removeItem(key), undefined),
  };
}

// Unusable storage only costs the reload restore; the live connection is unaffected.
function withStorage<T>(run: (storage: Storage) => T, fallback: T): T {
  try {
    return typeof window === 'undefined' ? fallback : run(window.localStorage);
  } catch {
    return fallback;
  }
}
