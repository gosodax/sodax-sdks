'use client';

import { ChainKeys } from '@sodax/types';
import { StacksWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { StacksXConnector } from './StacksXConnector.js';
import { StacksXService } from './StacksXService.js';
import { STACKS_PROVIDERS } from './constants.js';

export const stacksWallets = chainWallets({
  chainType: 'STACKS',
  marker: 'sodax:wallets:stacks',
  settings: {},
  createService: walletConfig => StacksXService.getInstance(walletConfig?.STACKS?.chains?.[ChainKeys.STACKS_MAINNET]),
  displayName: 'Stacks',
  defaultConnectors: () => STACKS_PROVIDERS.map(c => new StacksXConnector(c)),
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.STACKS;
    const address = connection?.xAccount.address;
    if (!address) return undefined;
    const connector = connection?.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
    const provider = connector instanceof StacksXConnector ? connector.getProvider() : undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.STACKS_MAINNET>(
      store.walletConfig?.STACKS?.chains?.[ChainKeys.STACKS_MAINNET],
    );
    return new StacksWalletProvider({ address, provider, defaults });
  },
});
