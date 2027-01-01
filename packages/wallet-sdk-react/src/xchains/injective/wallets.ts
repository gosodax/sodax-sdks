'use client';

import { ChainKeys } from '@sodax/types';
import { getEthereumAddress } from '@sodax/injective-sdk';
import { Wallet } from '@sodax/injective-sdk/wallet';
import { InjectiveWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets, createDefaultActions } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { InjectiveXConnector } from './InjectiveXConnector.js';
import { InjectiveXService } from './InjectiveXService.js';
import { reconnectInjective } from './actions.js';

export const injectiveWallets = chainWallets({
  chainType: 'INJECTIVE',
  marker: 'sodax:wallets:injective',
  settings: {},
  createService: walletConfig =>
    InjectiveXService.getInstance(walletConfig?.INJECTIVE?.chains?.[ChainKeys.INJECTIVE_MAINNET]),
  displayName: 'Injective',
  defaultConnectors: () => [
    new InjectiveXConnector('MetaMask', Wallet.Metamask),
    new InjectiveXConnector('Keplr', Wallet.Keplr),
    new InjectiveXConnector('Leap', Wallet.Leap),
  ],
  createActions: (service, getStore) => ({
    ...createDefaultActions('INJECTIVE', service, getStore),
    signMessage: async (message: string) => {
      const store = getStore();
      const address = store.xConnections.INJECTIVE?.xAccount.address;
      if (!address) throw new Error('Injective address not found');

      const ethereumAddress = getEthereumAddress(address);
      const walletStrategy = service.walletStrategy;
      const res = await walletStrategy.signArbitrary(
        walletStrategy.getWallet() === Wallet.Metamask ? ethereumAddress : address,
        message,
      );
      if (!res) throw new Error('Injective signature not found');
      return res;
    },
  }),
  createWalletProvider: (service, getStore) => {
    if (!service) return undefined;
    const defaults = getEntryDefaults<typeof ChainKeys.INJECTIVE_MAINNET>(
      getStore().walletConfig?.INJECTIVE?.chains?.[ChainKeys.INJECTIVE_MAINNET],
    );
    return new InjectiveWalletProvider({ msgBroadcaster: service.msgBroadcaster, defaults });
  },
  reconnect: reconnectInjective,
});
