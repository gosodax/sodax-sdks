'use client';

import { ChainKeys } from '@sodax/types';
import { CardanoWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { CardanoXConnector } from './CardanoXConnector.js';
import { CardanoXService } from './CardanoXService.js';

export const cardanoWallets = chainWallets({
  chainType: 'CARDANO',
  marker: 'sodax:wallets:cardano',
  settings: {},
  createService: walletConfig =>
    CardanoXService.getInstance(walletConfig?.CARDANO?.chains?.[ChainKeys.CARDANO_MAINNET]),
  displayName: 'Cardano',
  defaultConnectors: () => [new CardanoXConnector()],
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.CARDANO;
    if (!connection?.xAccount.address) return undefined;
    const connector = connection.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
    if (!(connector instanceof CardanoXConnector)) return undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.CARDANO_MAINNET>(
      store.walletConfig?.CARDANO?.chains?.[ChainKeys.CARDANO_MAINNET],
    );
    return new CardanoWalletProvider({ wallet: connector.getWallet(), defaults });
  },
});
