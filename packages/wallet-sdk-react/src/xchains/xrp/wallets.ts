'use client';

import { ChainKeys } from '@sodax/types';
import { XrpWalletProvider } from '@sodax/wallet-sdk-core';
import { chainWallets } from '@/chainWallets.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';
import { XrpXConnector } from './XrpXConnector.js';
import { XrpXService } from './XrpXService.js';

export const xrpWallets = chainWallets({
  chainType: 'XRP',
  marker: 'sodax:wallets:xrp',
  settings: {},
  createService: walletConfig => XrpXService.getInstance(walletConfig?.XRP?.chains?.[ChainKeys.XRP_MAINNET]),
  displayName: 'XRP Ledger',
  defaultConnectors: () => [new XrpXConnector()],
  // The wallet modal refuses a connector that reads as not installed, and GemWallet reads that way until
  // `@gemwallet/api` has heard from the extension: ask once, then republish so the modal reads it again.
  discoverConnectors: async (_service, getStore) => {
    if (!(await XrpXConnector.detect())) return;
    getStore().setXConnectors('XRP', [...(getStore().xConnectorsByChain.XRP ?? [])]);
  },
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.XRP;
    const address = connection?.xAccount.address;
    if (!address) return undefined;
    const connector = connection?.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
    // The connector adapts `@gemwallet/api` to the structural shape the core provider expects,
    // so wallet-sdk-core needs no GemWallet dependency of its own.
    const gemWallet = connector instanceof XrpXConnector ? connector.getGemWallet() : undefined;
    if (!gemWallet) return undefined;
    const entry = store.walletConfig?.XRP?.chains?.[ChainKeys.XRP_MAINNET];
    const defaults = getEntryDefaults<typeof ChainKeys.XRP_MAINNET>(entry);
    return new XrpWalletProvider({ gemWallet, address, endpoint: entry?.rpcUrl, defaults });
  },
});
