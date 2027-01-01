'use client';

import { ChainKeys } from '@sodax/types';
import { StellarWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets, createDefaultActions } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { type StellarWalletType, StellarWalletsKitXConnector } from './StellarWalletsKitXConnector.js';
import { StellarXService } from './StellarXService.js';
import { reconnectStellar } from './actions.js';

export const stellarWallets = chainWallets({
  chainType: 'STELLAR',
  marker: 'sodax:wallets:stellar',
  settings: {},
  createService: walletConfig => {
    const stellarRpc = walletConfig?.STELLAR?.chains?.[ChainKeys.STELLAR_MAINNET];
    return StellarXService.getInstance(stellarRpc?.horizonRpcUrl, stellarRpc?.sorobanRpcUrl);
  },
  displayName: 'Stellar',
  defaultConnectors: () => [],
  discoverConnectors: async (service, getStore) => {
    // Hana Stellar injects `window.hanaWallet.stellar` lazily and the kit has no event API, so poll until the list
    // settles.
    const STELLAR_DISCOVER_DELAYS_MS = [0, 100, 500] as const;
    let lastIds = '';
    for (const delay of STELLAR_DISCOVER_DELAYS_MS) {
      if (delay) await new Promise(r => setTimeout(r, delay));
      const wallets = await service.walletsKit.getSupportedWallets();
      const connectors = wallets
        .filter((w: StellarWalletType) => w.isAvailable)
        .map((w: StellarWalletType) => new StellarWalletsKitXConnector(w));
      const ids = connectors
        .map(c => c.id)
        .sort()
        .join(',');
      if (ids === lastIds) break;
      lastIds = ids;
      service.setXConnectors(connectors);
      getStore().setXConnectors('STELLAR', connectors);
    }
  },
  createActions: (service, getStore) => ({
    ...createDefaultActions('STELLAR', service, getStore),
    signMessage: async (message: string) => {
      const res = await service.walletsKit.signMessage(message);
      return res.signedMessage;
    },
  }),
  createWalletProvider: (service, getStore) => {
    if (!service?.walletsKit) return undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.STELLAR_MAINNET>(
      getStore().walletConfig?.STELLAR?.chains?.[ChainKeys.STELLAR_MAINNET],
    );
    return new StellarWalletProvider({
      type: 'BROWSER_EXTENSION',
      walletsKit: service.walletsKit,
      network: 'PUBLIC',
      defaults,
    });
  },
  reconnect: reconnectStellar,
});
