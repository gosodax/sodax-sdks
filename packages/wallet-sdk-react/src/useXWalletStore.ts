import { ChainTypeArr, type ChainType, type GetWalletProviderType } from '@sodax/types';
import { create } from 'zustand';
import { createJSONStorage, persist, devtools } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import type { XService, XConnector } from './core/index.js';
import type { XConnection, IWalletProvider } from './types/index.js';
import type { ChainActions } from './types/chainActions.js';
import type { SodaxWalletConfig } from './types/config.js';
import { createChainServices, type SodaxChainWallets } from './chainWallets.js';
import { sanitizePersistedXWalletState } from './persistSanitize.js';

/** The slot is empty until a wallet connects. */
export type GetWalletProviderReturnType<K extends ChainType | undefined> = K extends ChainType
  ? GetWalletProviderType<K> | undefined
  : undefined;

type XWalletStore = {
  xServices: Partial<Record<ChainType, XService>>;
  /** Persisted to localStorage. */
  xConnections: Partial<Record<ChainType, XConnection>>;
  xConnectorsByChain: Partial<Record<ChainType, XConnector[]>>;
  enabledChains: ChainType[];
  chainActions: Partial<Record<ChainType, ChainActions>>;
  walletProviders: Partial<Record<ChainType, IWalletProvider>>;
  /** Source of `defaults` for non-provider chains; Hydrators read `WalletConfigContext` instead. */
  walletConfig: SodaxWalletConfig | undefined;
  /** The code of the mounted chain types. Empty until a provider mounts. */
  chainWallets: SodaxChainWallets;
  /**
   * Persisted intent: stops Hydrators from restoring a wallet the user disconnected. Cleared by
   * `<Chain>Actions.connect`.
   */
  userDisconnected: Partial<Record<ChainType, boolean>>;

  setXConnection: (xChainType: ChainType, xConnection: XConnection) => void;
  unsetXConnection: (xChainType: ChainType) => void;
  setXConnectors: (xChainType: ChainType, connectors: XConnector[]) => void;
  registerChainActions: (xChainType: ChainType, actions: ChainActions) => void;
  getWalletProvider: <K extends ChainType | undefined>(xChainType: K) => GetWalletProviderReturnType<K>;
  setWalletProvider: (xChainType: ChainType, provider: IWalletProvider | undefined) => void;
  initChainServices: (walletConfig: SodaxWalletConfig, chainWallets: SodaxChainWallets) => void;
  cleanupDisabledConnections: () => void;
  markUserDisconnected: (xChainType: ChainType) => void;
  clearUserDisconnected: (xChainType: ChainType) => void;
};

export const useXWalletStore = create<XWalletStore>()(
  devtools(
    persist(
      immer((set, get) => ({
        xServices: {},
        xConnections: {},
        xConnectorsByChain: {},
        enabledChains: [],
        chainActions: {},
        walletProviders: {},
        walletConfig: undefined,
        chainWallets: {},
        userDisconnected: {},

        setXConnection: (xChainType: ChainType, xConnection: XConnection) => {
          set(state => {
            state.xConnections[xChainType] = xConnection;
          });
          // Non-provider chains (Bitcoin, Stellar, …) have no Hydrator to rebuild their wallet provider.
          const factory = get().chainWallets[xChainType]?.createWalletProvider;
          if (factory) {
            const service = get().xServices[xChainType];
            if (service) {
              const provider = factory(service, () => get());
              get().setWalletProvider(xChainType, provider);
            }
          }
        },

        unsetXConnection: (xChainType: ChainType) => {
          set(state => {
            delete state.xConnections[xChainType];
            delete state.walletProviders[xChainType];
          });
        },

        setXConnectors: (xChainType: ChainType, connectors: XConnector[]) => {
          set(state => {
            state.xConnectorsByChain[xChainType] = connectors;
          });
        },

        registerChainActions: (xChainType: ChainType, actions: ChainActions) => {
          set(state => {
            state.chainActions[xChainType] = actions;
          });
        },

        setWalletProvider: (xChainType: ChainType, provider: IWalletProvider | undefined) => {
          set(state => {
            if (provider) {
              state.walletProviders[xChainType] = provider;
            } else {
              delete state.walletProviders[xChainType];
            }
          });
        },

        getWalletProvider: <K extends ChainType | undefined>(xChainType: K): GetWalletProviderReturnType<K> => {
          if (!xChainType) return undefined as GetWalletProviderReturnType<K>;
          return get().walletProviders[xChainType] as GetWalletProviderReturnType<K>;
        },

        initChainServices: (walletConfig: SodaxWalletConfig, chainWallets: SodaxChainWallets) => {
          const result = createChainServices(walletConfig, chainWallets, () => get());
          set(state => {
            state.xServices = result.xServices;
            state.enabledChains = result.enabledChains;
            // Merge, not replace: Hydrator and Actions effects of provider-managed chains may have run first.
            Object.assign(state.xConnectorsByChain, result.xConnectorsByChain);
            Object.assign(state.chainActions, result.chainActions);
          });
          // Outside immer: its WritableDraft rejects viem's deep-readonly types, and these fields are never mutated.
          set({ walletConfig, chainWallets });
        },

        cleanupDisabledConnections: () => {
          set(state => {
            for (const chainType of ChainTypeArr) {
              if (state.xConnections[chainType] && !state.enabledChains.includes(chainType)) {
                delete state.xConnections[chainType];
                delete state.walletProviders[chainType];
              }
            }
          });
        },

        markUserDisconnected: (xChainType: ChainType) => {
          set(state => {
            state.userDisconnected[xChainType] = true;
          });
        },

        clearUserDisconnected: (xChainType: ChainType) => {
          set(state => {
            delete state.userDisconnected[xChainType];
          });
        },
      })),
      {
        // Kept from the xwagmi era: renaming it would drop existing users' persisted connections.
        name: 'xwagmi-store',
        // Throwing makes zustand skip persistence (SSR, blocked storage). Probe a write: Safari only throws on writes.
        storage: createJSONStorage(() => {
          if (typeof window === 'undefined') throw new Error('no window');
          const probe = '__sodax_probe__';
          window.localStorage.setItem(probe, '1');
          window.localStorage.removeItem(probe);
          return window.localStorage;
        }),
        partialize: state => ({
          xConnections: state.xConnections,
          userDisconnected: state.userDisconnected,
        }),
        merge: (persisted, current) => ({ ...current, ...sanitizePersistedXWalletState(persisted) }),
      },
    ),
    { name: 'xwagmi-store' },
  ),
);
