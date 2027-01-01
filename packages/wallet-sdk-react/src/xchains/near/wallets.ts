'use client';

import { ChainKeys } from '@sodax/types';
import { NearWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets, createDefaultActions } from '@/chainWallets.js';
import { getEntryDefaults, getRpcUrl } from '@/utils/walletRpcConfig.js';
import { NearXConnector } from './NearXConnector.js';
import { NearXService } from './NearXService.js';

export const nearWallets = chainWallets({
  chainType: 'NEAR',
  marker: 'sodax:wallets:near',
  settings: {},
  createService: walletConfig =>
    NearXService.getInstance(getRpcUrl(walletConfig?.NEAR?.chains?.[ChainKeys.NEAR_MAINNET])),
  displayName: 'NEAR',
  defaultConnectors: () => [],
  discoverConnectors: async (service, getStore) => {
    await service.walletSelector.whenManifestLoaded;
    const connectors = service.walletSelector.availableWallets.map(w => new NearXConnector(w));
    service.setXConnectors(connectors);
    getStore().setXConnectors('NEAR', connectors);
  },
  createActions: (service, getStore) => ({
    ...createDefaultActions('NEAR', service, getStore),
    disconnect: async () => {
      try {
        service.walletSelector.disconnect();
      } finally {
        getStore().unsetXConnection('NEAR');
      }
    },
  }),
  createWalletProvider: (service, getStore) => {
    if (!service?.walletSelector) return undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.NEAR_MAINNET>(
      getStore().walletConfig?.NEAR?.chains?.[ChainKeys.NEAR_MAINNET],
    );
    return new NearWalletProvider({ wallet: service.walletSelector, defaults });
  },
});
