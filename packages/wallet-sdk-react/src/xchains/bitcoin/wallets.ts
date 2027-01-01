'use client';

import { ChainKeys, detectBitcoinAddressType, usesBip322MessageSigning } from '@sodax/types';
import { chainWallets, createDefaultActions } from '@/chainWallets.js';
import { getEntryDefaults, getRpcUrl } from '@/utils/walletRpcConfig.js';
import { BitcoinHanaXConnector } from './BitcoinHanaXConnector.js';
import { BitcoinXConnector } from './BitcoinXConnector.js';
import { BitcoinXService } from './BitcoinXService.js';
import { OKXXConnector } from './OKXXConnector.js';
import { UnisatXConnector } from './UnisatXConnector.js';
import { XverseXConnector } from './XverseXConnector.js';
import { hasSignBip322, hasSignEcdsa } from './bitcoinSignGuards.js';

export const bitcoinWallets = chainWallets({
  chainType: 'BITCOIN',
  marker: 'sodax:wallets:bitcoin',
  settings: {},
  createService: walletConfig =>
    BitcoinXService.getInstance(getRpcUrl(walletConfig?.BITCOIN?.chains?.[ChainKeys.BITCOIN_MPC_MAINNET])),
  displayName: 'Bitcoin',
  defaultConnectors: walletConfig => {
    const defaults = getEntryDefaults<typeof ChainKeys.BITCOIN_MPC_MAINNET>(
      walletConfig?.BITCOIN?.chains?.[ChainKeys.BITCOIN_MPC_MAINNET],
    );
    return [
      new UnisatXConnector(defaults),
      new XverseXConnector(defaults),
      new OKXXConnector(defaults),
      new BitcoinHanaXConnector(defaults),
    ];
  },
  createActions: (service, getStore) => ({
    ...createDefaultActions('BITCOIN', service, getStore),
    signMessage: async (message: string) => {
      const store = getStore();
      const connection = store.xConnections.BITCOIN;
      const connector = connection?.xConnectorId ? service.getXConnectorById(connection.xConnectorId) : undefined;
      if (!connection || !(connector instanceof BitcoinXConnector)) {
        throw new Error('Bitcoin wallet not connected');
      }
      const address = connection.xAccount.address;
      if (!address) throw new Error('Bitcoin address not found');
      // Prefer the live provider from `connect()`; after a page reload it is gone, so rebuild it from the stored
      // account.
      const walletProvider = connector.getWalletProvider() ?? connector.recreateWalletProvider(connection.xAccount);
      if (!walletProvider) {
        throw new Error(`${connector.id} has no wallet provider`);
      }
      // P2WPKH/P2TR sign via BIP322, P2SH/P2PKH via ECDSA.
      if (usesBip322MessageSigning(detectBitcoinAddressType(address))) {
        if (!hasSignBip322(walletProvider)) {
          throw new Error(`${connector.id} does not support BIP-322 signing`);
        }
        return walletProvider.signBip322Message(message);
      }
      if (!hasSignEcdsa(walletProvider)) {
        throw new Error(`${connector.id} does not support ECDSA signing`);
      }
      return walletProvider.signEcdsaMessage(message);
    },
  }),
  createWalletProvider: (service, getStore) => {
    const store = getStore();
    const connection = store.xConnections.BITCOIN;
    if (!connection?.xConnectorId) return undefined;
    const connector = service.getXConnectorById(connection.xConnectorId);
    if (!(connector instanceof BitcoinXConnector)) return undefined;
    return connector.recreateWalletProvider(connection.xAccount);
  },
});
