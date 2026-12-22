import type { IXConnector } from '@/types/interfaces.js';

export type SortConnectorsOptions = {
  /** Exact connector ids; earlier entries rank higher. */
  preferred?: readonly string[];
};

/** Stable sort for display: `preferred` ids first, then installed wallets, then the original order. */
export function sortConnectors<T extends IXConnector>(
  connectors: readonly T[],
  options: SortConnectorsOptions = {},
): T[] {
  const { preferred = [] } = options;
  const preferredIndex = new Map(preferred.map((id, i) => [id, i]));

  return [...connectors]
    .map((connector, originalIndex) => ({ connector, originalIndex }))
    .sort((a, b) => {
      const aPref = preferredIndex.get(a.connector.id);
      const bPref = preferredIndex.get(b.connector.id);
      if (aPref !== bPref) {
        if (aPref === undefined) return 1;
        if (bPref === undefined) return -1;
        return aPref - bPref;
      }
      if (a.connector.isInstalled !== b.connector.isInstalled) {
        return a.connector.isInstalled ? -1 : 1;
      }
      return a.originalIndex - b.originalIndex;
    })
    .map(({ connector }) => connector);
}
