'use client';

import { ChainKeys } from '@sodax/types';
import { TronWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets, createDefaultActions } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { TronXConnector } from './TronXConnector.js';
import { TronXService } from './TronXService.js';

export const tronWallets = chainWallets({
  chainType: 'TRON',
  marker: 'sodax:wallets:tron',
  settings: {},
  createService: walletConfig => TronXService.getInstance(walletConfig?.TRON?.chains?.[ChainKeys.TRON_MAINNET]),
  displayName: 'Tron',
  defaultConnectors: () => [new TronXConnector()],
  createActions: (service, getStore) => ({
    ...createDefaultActions('TRON', service, getStore),
    signMessage: async (message: string) => {
      const connection = getStore().xConnections.TRON;
      const connector = connection?.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
      const address = connection?.xAccount.address;
      if (!(connector instanceof TronXConnector) || !address) throw new Error('Tron wallet not connected');
      return connector.signMessage(message, address);
    },
  }),
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.TRON;
    const address = connection?.xAccount.address;
    if (!address) return undefined;
    const connector = connection?.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
    if (!(connector instanceof TronXConnector)) return undefined;
    const entry = store.walletConfig?.TRON?.chains?.[ChainKeys.TRON_MAINNET];
    const defaults = getEntryDefaults<typeof ChainKeys.TRON_MAINNET>(entry);
    // Built even before the wallet is found: on a page reload this runs ahead of TIP-6963 discovery,
    // so signing re-resolves the provider per call instead of capturing what exists now.
    return new TronWalletProvider({
      tronWeb: connector.getTronWeb(),
      provider: connector.getProvider(),
      getProvider: () => connector.getProvider(),
      address,
      endpoint: entry?.rpcUrl,
      defaults,
    });
  },
});
