'use client';

import { ChainKeys } from '@sodax/types';
import { ZcashWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { ZcashXConnector } from './ZcashXConnector.js';
import { ZcashXService } from './ZcashXService.js';

export const zcashWallets = chainWallets({
  chainType: 'ZCASH',
  marker: 'sodax:wallets:zcash',
  settings: {},
  createService: walletConfig => ZcashXService.getInstance(walletConfig?.ZCASH?.chains?.[ChainKeys.ZCASH_MAINNET]),
  displayName: 'Zcash',
  defaultConnectors: () => [new ZcashXConnector()],
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.ZCASH;
    if (!connection?.xAccount.address) return undefined;
    const connector = connection.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
    if (!(connector instanceof ZcashXConnector)) return undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.ZCASH_MAINNET>(
      store.walletConfig?.ZCASH?.chains?.[ChainKeys.ZCASH_MAINNET],
    );
    return new ZcashWalletProvider({ wallet: connector.getWallet(), defaults });
  },
});
