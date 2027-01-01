'use client';

import { ChainKeys } from '@sodax/types';
import { TonWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { TonXConnector } from './TonXConnector.js';
import { TonXService } from './TonXService.js';

export const tonWallets = chainWallets({
  chainType: 'TON',
  marker: 'sodax:wallets:ton',
  settings: {},
  createService: walletConfig =>
    TonXService.getInstance({
      rpcUrl: walletConfig?.TON?.chains?.[ChainKeys.TON_MAINNET]?.rpcUrl,
      manifestUrl: walletConfig?.TON?.manifestUrl,
    }),
  displayName: 'TON',
  defaultConnectors: () => [new TonXConnector()],
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.TON;
    if (!connection?.xAccount.address) return undefined;
    const connector = connection.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
    if (!(connector instanceof TonXConnector)) return undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.TON_MAINNET>(
      store.walletConfig?.TON?.chains?.[ChainKeys.TON_MAINNET],
    );
    return new TonWalletProvider({ tonConnect: connector.getTonConnect(), defaults });
  },
});
