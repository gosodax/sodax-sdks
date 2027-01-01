import type { ComponentType, ReactNode } from 'react';
import { type ChainType, ChainTypeArr } from '@sodax/types';
import { XConnector, type XService } from './core/index.js';
import type { ChainActions, ChainActionsRegistry } from './types/chainActions.js';
import type { ChainTypeConfig, SodaxWalletConfig } from './types/config.js';
import type { IWalletProvider, XConnection } from './types/index.js';
import type { IXConnector } from './types/interfaces.js';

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

type ChainWalletsParts<T extends ChainType, S extends XService = XService> = {
  readonly chainType: T;
  /** Found in a bundle exactly when the chain type's wallet code is in it. */
  readonly marker: string;
  /** What `.with()` was given so far: the chain type's slot of `SodaxWalletConfig`. */
  readonly settings: ChainTypeConfig<T>;
  createService(walletConfig?: SodaxWalletConfig): S;
  displayName: string;
  /** Consumers can override it when rendering. */
  iconUrl?: string;
  /**
   * Set for a chain type whose wallet library needs React context. It then owns the connectors, actions and wallet
   * provider, and the optional members below do not apply.
   */
  readonly Provider?: ComponentType<{ config: ChainTypeConfig<T>; children: ReactNode }>;
  /**
   * Connectors known at build time. Takes `walletConfig` because some connectors (e.g. Bitcoin) build wallet providers
   * eagerly and need `defaults`.
   */
  defaultConnectors?(walletConfig?: SodaxWalletConfig): XConnector[];
  /** If omitted, uses createDefaultActions(). */
  createActions?(service: S, getStore: StoreAccessor): ChainActions;
  /** Called on setXConnection(). */
  createWalletProvider?(service: S, getStore: StoreAccessor): IWalletProvider | undefined;
  /**
   * Async discovery for wallets only detectable at runtime (e.g. Stellar's extension scan, NEAR's wallet manifest).
   * Runs once after init, then updates `xConnectorsByChain`.
   */
  discoverConnectors?(service: S, getStore: StoreAccessor): Promise<void>;
  /** Restores the persisted connection in a wallet library that keeps its own state. Runs once after hydration. */
  reconnect?(): Promise<void>;
};

/**
 * Everything the wallet layer needs from one chain type. Import it from the chain type's path. An app passes it to
 * `SodaxChainWalletsProvider`, after `.with()` if it has settings; the other members are for the SDK.
 */
export type ChainWallets<T extends ChainType> = ChainWalletsParts<T> & {
  /** The same wallets with `settings` over the ones they have; a field given again is replaced whole. */
  readonly with: (settings: ChainTypeConfig<T>) => ChainWallets<T>;
};

/** One entry per chain type, each under its own name. Only the chain types listed here are enabled. */
export type SodaxChainWallets = {
  readonly [T in ChainType]?: ChainWallets<T>;
};

/** Infers `S` from `createService` so every callback gets the concrete service type, then erases it. */
// Marked so a bundler drops an entry that nothing uses, when an app imports its path for a class only.
/* @__NO_SIDE_EFFECTS__ */
export function chainWallets<T extends ChainType, S extends XService>(parts: ChainWalletsParts<T, S>): ChainWallets<T> {
  return {
    ...parts,
    with: settings => chainWallets({ ...parts, settings: { ...parts.settings, ...settings } }),
  };
}

/** The config the entries carry, in the shape `SodaxWalletProvider` takes. Throws on a value that is not an entry. */
export function walletConfigOf(wallets: SodaxChainWallets): SodaxWalletConfig {
  const config: SodaxWalletConfig = {};
  const addSlot = <T extends ChainType>(chainType: T): void => {
    const settings = wallets[chainType]?.settings;
    if (settings) config[chainType] = settings;
  };
  // `wallets` and its values are checked because JavaScript callers can pass a v2 config here.
  for (const [slot, entry] of Object.entries(wallets ?? { EVM: null })) {
    if (entry === undefined) continue;
    const chainType = ChainTypeArr.find(known => known === slot && known === entry?.chainType);
    if (!chainType) {
      const name = slot.toLowerCase();
      throw new Error(
        `[SodaxChainWalletsProvider] wallets.${slot} is not the entry of a chain type. Write wallets={{ ${slot.toUpperCase()}: ${name}Wallets }}, or ${name}Wallets.with({ … }) to pass settings, with import { ${name}Wallets } from '@sodax/wallet-sdk-react/xchains/${name}'.`,
      );
    }
    addSlot(chainType);
  }
  return config;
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
        `[wallet-sdk-react] ${chainType} connector "${item.id}" must extend XConnector — skipping. Implement the abstract XConnector class instead of raw IXConnector for full SDK support.`,
      );
      return false;
    }
    return true;
  });
}

export const createDefaultActions = (
  chainType: ChainType,
  service: XService,
  getStore: StoreAccessor,
): ChainActions => ({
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

/** Creates the services of every chain type that has both a slot in `walletConfig` and an entry in `wallets`. */
export const createChainServices = (
  walletConfig: SodaxWalletConfig,
  wallets: SodaxChainWallets,
  getStore: StoreAccessor,
): ChainServicesResult => {
  const xServices: Partial<Record<ChainType, XService>> = {};
  const xConnectorsByChain: Partial<Record<ChainType, IXConnector[]>> = {};
  const enabledChains: ChainType[] = [];
  const chainActions: ChainActionsRegistry = {};

  for (const chainType of ChainTypeArr) {
    const entry = wallets[chainType];
    const slot = walletConfig[chainType];
    if (!entry || slot === undefined) continue;

    const service = entry.createService(walletConfig);
    xServices[chainType] = service;
    enabledChains.push(chainType);

    if (!entry.Provider) {
      const connectors = slot.connectors
        ? narrowConnectors(slot.connectors, chainType)
        : (entry.defaultConnectors?.(walletConfig) ?? []);
      service.setXConnectors(connectors);
      xConnectorsByChain[chainType] = connectors;

      chainActions[chainType] = entry.createActions
        ? entry.createActions(service, getStore)
        : createDefaultActions(chainType, service, getStore);

      entry.discoverConnectors?.(service, getStore).catch(err => {
        console.warn(`[wallet-sdk-react] discoverConnectors failed for ${chainType}:`, err);
      });
    }
  }

  return { xServices, xConnectorsByChain, enabledChains, chainActions };
};
