import { useCallback, useState } from 'react';

/** The key and JSON format `@solana/wallet-adapter-react` uses, so users stay connected across the change. */
const STORAGE_KEY = 'walletName';

function readName(): string | null {
  try {
    const stored: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null');
    return typeof stored === 'string' ? stored : null;
  } catch {
    return null; // Storage is blocked, or holds something else
  }
}

function writeName(name: string | null): void {
  try {
    if (name === null) globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(name));
  } catch (error) {
    console.error(error);
  }
}

/** The name of the selected wallet, remembered across page loads. */
export function useStoredName(): [string | null, (name: string | null) => void] {
  const [name, setName] = useState(readName);
  const store = useCallback((next: string | null) => {
    writeName(next);
    setName(next);
  }, []);
  return [name, store];
}
