import {
  type ChainType,
  ChainKeys,
  ChainTypeArr,
  detectBitcoinAddressType,
  usesBip322MessageSigning,
} from '@sodax/types';
import {
  InjectiveWalletProvider,
  StellarWalletProvider,
  NearWalletProvider,
  StacksWalletProvider,
  TronWalletProvider,
  XrpWalletProvider,
  TonWalletProvider,
  ZcashWalletProvider,
  CardanoWalletProvider,
} from '@sodax/wallet-sdk-core';
import { Wallet } from '@sodax/injective-sdk/wallet';
import { getEthereumAddress } from '@sodax/injective-sdk';

import { XConnector, type XService } from './core/index.js';
import type { IWalletProvider, XConnection } from './types/index.js';
import type { IXConnector } from './types/interfaces.js';
import type { SodaxWalletConfig } from './types/config.js';
import type { ChainActions, ChainActionsRegistry } from './types/chainActions.js';
import { getEntryDefaults, getRpcUrl } from './utils/walletRpcConfig.js';

import { EvmXService } from './xchains/evm/index.js';
import { SolanaXService } from './xchains/solana/SolanaXService.js';
import { SuiXService } from './xchains/sui/index.js';
import { StellarXService, StellarWalletsKitXConnector } from './xchains/stellar/index.js';
import type { StellarWalletType } from './xchains/stellar/StellarWalletsKitXConnector.js';
import { InjectiveXConnector, InjectiveXService } from './xchains/injective/index.js';
import { BitcoinXService } from './xchains/bitcoin/BitcoinXService.js';
import { UnisatXConnector } from './xchains/bitcoin/UnisatXConnector.js';
import { XverseXConnector } from './xchains/bitcoin/XverseXConnector.js';
import { OKXXConnector } from './xchains/bitcoin/OKXXConnector.js';
import { BitcoinHanaXConnector } from './xchains/bitcoin/BitcoinHanaXConnector.js';
import { BitcoinXConnector } from './xchains/bitcoin/BitcoinXConnector.js';
import { hasSignBip322, hasSignEcdsa } from './xchains/bitcoin/bitcoinSignGuards.js';
import { NearXService } from './xchains/near/NearXService.js';
import { NearXConnector } from './xchains/near/NearXConnector.js';
import { StacksXService, StacksXConnector, STACKS_PROVIDERS } from './xchains/stacks/index.js';
import { TronXService, TronXConnector } from './xchains/tron/index.js';
import { XrpXService, XrpXConnector } from './xchains/xrp/index.js';
import { TonXService, TonXConnector } from './xchains/ton/index.js';
import { ZcashXService, ZcashXConnector } from './xchains/zcash/index.js';
import { CardanoXService, CardanoXConnector } from './xchains/cardano/index.js';

/** Store accessor — avoids a circular dependency with useXWalletStore. */
export type StoreAccessor = () => {
  xConnections: Partial<Record<ChainType, XConnection>>;
  xConnectorsByChain: Partial<Record<ChainType, XConnector[]>>;
  xServices: Partial<Record<ChainType, XService>>;
  setXConnectors: (xChainType: ChainType, connectors: XConnector[]) => void;
  unsetXConnection: (xChainType: ChainType) => void;
  setWalletProvider: (xChainType: ChainType, provider: IWalletProvider | undefined) => void;
  /** Source of the per-chain `defaults` forwarded to core wallet provider constructors. */
  walletConfig: SodaxWalletConfig | undefined;
};

export type ChainServiceFactory<S extends XService = XService> = {
  createService(walletConfig?: SodaxWalletConfig): S;
  displayName: string;
  /** Consumers can override it when rendering. */
  iconUrl?: string;
  /**
   * Connectors known at build time; ignored for provider-managed chains. Takes `walletConfig` because some connectors
   * (e.g. Bitcoin) build wallet providers eagerly and need `defaults`.
   */
  defaultConnectors(walletConfig?: SodaxWalletConfig): XConnector[];
  /** true = needs React provider (EVM/Solana/Sui), false = browser extension APIs. */
  providerManaged: boolean;
  /** ChainActions for non-provider chains. If omitted, uses createDefaultActions(). */
  createActions?(service: S, getStore: StoreAccessor): ChainActions;
  /** Wallet provider for non-provider chains. Called on setXConnection(). */
  createWalletProvider?(service: S, getStore: StoreAccessor): IWalletProvider | undefined;
  /**
   * Async discovery for wallets only detectable at runtime (e.g. Stellar's extension scan, NEAR's wallet manifest).
   * Runs once after init, then updates `xConnectorsByChain`.
   */
  discoverConnectors?(service: S, getStore: StoreAccessor): Promise<void>;
};

/**
 * Infers `S` from `createService` so every callback gets the concrete service type, then erases it for the registry.
 */
function defineChain<S extends XService>(factory: ChainServiceFactory<S>): ChainServiceFactory {
  return factory;
}

export type ChainServicesResult = {
  xServices: Partial<Record<ChainType, XService>>;
  xConnectorsByChain: Partial<Record<ChainType, IXConnector[]>>;
  enabledChains: ChainType[];
  chainActions: ChainActionsRegistry;
};

/**
 * The store holds `XConnector[]`, so consumer connectors typed as `IXConnector` must be real `XConnector` instances.
 */
function narrowConnectors(items: readonly IXConnector[], chainType: ChainType): XConnector[] {
  return items.filter((item): item is XConnector => {
    if (!(item instanceof XConnector)) {
      console.warn(
        `[chainRegistry] ${chainType} connector "${item.id}" must extend XConnector — skipping. Implement the abstract XConnector class instead of raw IXConnector for full SDK support.`,
      );
      return false;
    }
    return true;
  });
}

function readConnectorsOverride(
  chainType: ChainType,
  walletConfig: SodaxWalletConfig | undefined,
): readonly IXConnector[] | undefined {
  return walletConfig?.[chainType]?.connectors;
}

function hasChainOfType(chainType: ChainType, walletConfig: SodaxWalletConfig): boolean {
  return walletConfig[chainType] !== undefined;
}

const createDefaultActions = (chainType: ChainType, service: XService, getStore: StoreAccessor): ChainActions => ({
  connect: async (xConnectorId: string) => {
    const connector = service.getXConnectorById(xConnectorId);
    return connector?.connect();
  },
  disconnect: async () => {
    const store = getStore();
    const connectorId = store.xConnections[chainType]?.xConnectorId;
    const connector = connectorId ? service.getXConnectorById(connectorId) : undefined;
    // Clear store even if wallet.disconnect() throws — UI must not get stuck "connected".
    try {
      await connector?.disconnect();
    } finally {
      store.unsetXConnection(chainType);
    }
  },
  getConnectors: () => getStore().xConnectorsByChain[chainType] ?? [],
  getConnection: () => getStore().xConnections[chainType],
});

export const chainRegistry: Record<string, ChainServiceFactory> = {
  EVM: defineChain({
    createService: () => EvmXService.getInstance(),
    displayName: 'EVM',
    defaultConnectors: () => [],
    providerManaged: true,
  }),
  SUI: defineChain({
    createService: () => SuiXService.getInstance(),
    displayName: 'Sui',
    defaultConnectors: () => [],
    providerManaged: true,
  }),
  SOLANA: defineChain({
    createService: () => SolanaXService.getInstance(),
    displayName: 'Solana',
    defaultConnectors: () => [],
    providerManaged: true,
  }),
  BITCOIN: defineChain({
    createService: walletConfig =>
      BitcoinXService.getInstance(getRpcUrl(walletConfig?.BITCOIN?.chains?.[ChainKeys.BITCOIN_MPC_MAINNET])),
    displayName: 'Bitcoin',
    defaultConnectors: (walletConfig?: SodaxWalletConfig) => {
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
    providerManaged: false,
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
  }),
  INJECTIVE: defineChain({
    createService: walletConfig =>
      InjectiveXService.getInstance(walletConfig?.INJECTIVE?.chains?.[ChainKeys.INJECTIVE_MAINNET]),
    displayName: 'Injective',
    defaultConnectors: () => [
      new InjectiveXConnector('MetaMask', Wallet.Metamask),
      new InjectiveXConnector('Keplr', Wallet.Keplr),
      new InjectiveXConnector('Leap', Wallet.Leap),
    ],
    providerManaged: false,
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
  }),
  STELLAR: defineChain({
    createService: walletConfig => {
      const stellarRpc = walletConfig?.STELLAR?.chains?.[ChainKeys.STELLAR_MAINNET];
      return StellarXService.getInstance(stellarRpc?.horizonRpcUrl, stellarRpc?.sorobanRpcUrl);
    },
    displayName: 'Stellar',
    defaultConnectors: () => [],
    providerManaged: false,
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
  }),
  NEAR: defineChain({
    createService: walletConfig =>
      NearXService.getInstance(getRpcUrl(walletConfig?.NEAR?.chains?.[ChainKeys.NEAR_MAINNET])),
    displayName: 'NEAR',
    defaultConnectors: () => [],
    providerManaged: false,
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
  }),
  STACKS: defineChain({
    createService: walletConfig => StacksXService.getInstance(walletConfig?.STACKS?.chains?.[ChainKeys.STACKS_MAINNET]),
    displayName: 'Stacks',
    defaultConnectors: () => STACKS_PROVIDERS.map(c => new StacksXConnector(c)),
    providerManaged: false,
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
  }),
  TRON: defineChain({
    createService: walletConfig => TronXService.getInstance(walletConfig?.TRON?.chains?.[ChainKeys.TRON_MAINNET]),
    displayName: 'Tron',
    defaultConnectors: () => [new TronXConnector()],
    providerManaged: false,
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
  }),
  XRP: defineChain({
    createService: walletConfig => XrpXService.getInstance(walletConfig?.XRP?.chains?.[ChainKeys.XRP_MAINNET]),
    displayName: 'XRP Ledger',
    defaultConnectors: () => [new XrpXConnector()],
    providerManaged: false,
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
  }),
  TON: defineChain({
    createService: walletConfig =>
      TonXService.getInstance({
        rpcUrl: walletConfig?.TON?.chains?.[ChainKeys.TON_MAINNET]?.rpcUrl,
        manifestUrl: walletConfig?.TON?.manifestUrl,
      }),
    displayName: 'TON',
    defaultConnectors: () => [new TonXConnector()],
    providerManaged: false,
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
  }),
  ZCASH: defineChain({
    createService: walletConfig => ZcashXService.getInstance(walletConfig?.ZCASH?.chains?.[ChainKeys.ZCASH_MAINNET]),
    displayName: 'Zcash',
    defaultConnectors: () => [new ZcashXConnector()],
    providerManaged: false,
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
  }),
  CARDANO: defineChain({
    createService: walletConfig =>
      CardanoXService.getInstance(walletConfig?.CARDANO?.chains?.[ChainKeys.CARDANO_MAINNET]),
    displayName: 'Cardano',
    defaultConnectors: () => [new CardanoXConnector()],
    providerManaged: false,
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
  }),
};

export const createChainServices = (walletConfig: SodaxWalletConfig, getStore: StoreAccessor): ChainServicesResult => {
  const xServices: Partial<Record<ChainType, XService>> = {};
  const xConnectorsByChain: Partial<Record<ChainType, IXConnector[]>> = {};
  const enabledChains: ChainType[] = [];
  const chainActions: ChainActionsRegistry = {};

  for (const chainType of ChainTypeArr) {
    if (!hasChainOfType(chainType, walletConfig)) continue;
    const factory = chainRegistry[chainType];
    if (!factory) continue;

    const service = factory.createService(walletConfig);
    xServices[chainType] = service;
    enabledChains.push(chainType);

    if (!factory.providerManaged) {
      const override = readConnectorsOverride(chainType, walletConfig);
      const connectors = override ? narrowConnectors(override, chainType) : factory.defaultConnectors(walletConfig);
      service.setXConnectors(connectors);
      xConnectorsByChain[chainType] = connectors;

      chainActions[chainType] = factory.createActions
        ? factory.createActions(service, getStore)
        : createDefaultActions(chainType, service, getStore);

      if (factory.discoverConnectors) {
        factory.discoverConnectors(service, getStore).catch(err => {
          console.warn(`[wallet-sdk-react] discoverConnectors failed for ${chainType}:`, err);
        });
      }
    }
  }

  return { xServices, xConnectorsByChain, enabledChains, chainActions };
};
