import type { ChainType } from '@sodax/types';
import type { XConnector } from '@/core/XConnector.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { matchesConnectorIdentifier } from '@/utils/matchConnectorIdentifier.js';

/** A union, so `{}` is a type error: at least one filter is required. */
export type UseIsWalletInstalledOptions =
  | {
      /** Wallet brands (e.g. `'hana'`), matched as in {@link matchesConnectorIdentifier}; any match counts. */
      connectors: readonly string[];
      chainType?: ChainType;
    }
  | {
      connectors?: readonly string[];
      chainType: ChainType;
    };

/**
 * True when an installed connector matches the filters; `connectors` and `chainType` combine with AND.
 *
 * @example
 * const hasHana = useIsWalletInstalled({ connectors: ['hana'] });
 * const hasAnyBitcoinWallet = useIsWalletInstalled({ chainType: 'BITCOIN' });
 * const hasHanaOnEvm = useIsWalletInstalled({ connectors: ['hana'], chainType: 'EVM' });
 */
export function useIsWalletInstalled(options: UseIsWalletInstalledOptions): boolean {
  const xConnectorsByChain = useXWalletStore(s => s.xConnectorsByChain);
  return isAnyConnectorInstalled(options, xConnectorsByChain);
}

/** Untyped callers passing no filter get `false` and a dev warning: throwing here would crash the render tree. */
export function isAnyConnectorInstalled(
  options: UseIsWalletInstalledOptions,
  xConnectorsByChain: Partial<Record<ChainType, XConnector[]>>,
): boolean {
  const { connectors: identifiers, chainType } = options;

  if (identifiers === undefined && chainType === undefined) {
    console.warn(
      '[useIsWalletInstalled] called without `connectors` or `chainType` — returning `false`. ' +
        'Supply at least one filter.',
    );
    return false;
  }

  if (identifiers && identifiers.length === 0) return false;

  const chainsToScan = chainType ? [xConnectorsByChain[chainType]] : Object.values(xConnectorsByChain);

  for (const chainConnectors of chainsToScan) {
    if (!chainConnectors) continue;
    for (const connector of chainConnectors) {
      if (!connector.isInstalled) continue;
      if (!identifiers) return true;
      if (identifiers.some(id => matchesConnectorIdentifier(connector, id))) return true;
    }
  }
  return false;
}
