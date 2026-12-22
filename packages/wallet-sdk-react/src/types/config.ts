import type {
  baseChainInfo,
  BitcoinChainKey,
  BitcoinRpcConfig,
  ChainKey,
  ChainType,
  EvmChainKey,
  InjectiveChainKey,
  InjectiveRpcConfig,
  NearChainKey,
  SolanaChainKey,
  StacksChainKey,
  TronChainKey,
  XrpChainKey,
  TonChainKey,
  ZcashChainKey,
  CardanoChainKey,
  StacksNetworkLike,
  StacksNetworkName,
  StellarChainKey,
  StellarRpcConfig,
  SuiChainKey,
} from '@sodax/types';
import type {
  BitcoinWalletDefaults,
  EvmWalletDefaults,
  InjectiveWalletDefaults,
  NearWalletDefaults,
  SolanaWalletDefaults,
  StacksWalletDefaults,
  StellarWalletDefaults,
  SuiWalletDefaults,
  TronWalletDefaults,
  XrpWalletDefaults,
  TonWalletDefaults,
  ZcashWalletDefaults,
  CardanoWalletDefaults,
} from '@sodax/wallet-sdk-core';
import type { State as WagmiState } from 'wagmi';
import type { WalletConnectParameters } from 'wagmi/connectors';
import type { IXConnector } from './interfaces.js';

type SimpleChainEntry<D> = {
  rpcUrl?: string;
  defaults?: D;
};

export type EvmChainEntry = SimpleChainEntry<EvmWalletDefaults>;
export type SolanaChainEntry = SimpleChainEntry<SolanaWalletDefaults>;
/** Sui speaks gRPC-web, not JSON-RPC, hence `grpcUrl`. The names are mutually exclusive: passing both is an error. */
export type SuiChainEntry = { defaults?: SuiWalletDefaults } & (
  | { grpcUrl?: string; rpcUrl?: never }
  /** @deprecated Renamed to `grpcUrl`. */
  | { grpcUrl?: never; rpcUrl?: string }
);
export type NearChainEntry = SimpleChainEntry<NearWalletDefaults>;
export type TronChainEntry = SimpleChainEntry<TronWalletDefaults>;
export type XrpChainEntry = SimpleChainEntry<XrpWalletDefaults>;
export type TonChainEntry = SimpleChainEntry<TonWalletDefaults>;
export type ZcashChainEntry = SimpleChainEntry<ZcashWalletDefaults>;
export type CardanoChainEntry = SimpleChainEntry<CardanoWalletDefaults>;

export type StellarChainEntry = StellarRpcConfig & { defaults?: StellarWalletDefaults };
export type BitcoinChainEntry = BitcoinRpcConfig & { defaults?: BitcoinWalletDefaults };
export type InjectiveChainEntry = InjectiveRpcConfig & { defaults?: InjectiveWalletDefaults };

// Stacks also accepts a preset network name, mirroring `RpcConfig[STACKS_MAINNET]` in `@sodax/types`.
export type StacksChainEntry = StacksNetworkName | (StacksNetworkLike & { defaults?: StacksWalletDefaults });

/** Wagmi-config-level settings shared across all configured EVM chains. */
export type EvmAdapterFields = {
  /** Attempt to reconnect previously connected wallets on mount. @default false */
  reconnectOnMount?: boolean;
  /**
   * When wagmi hydrates, not whether the app is SSR: `true` defers reconnect to an effect, `false` runs it in render
   * and triggers React's "setState during render" warning.
   *
   * @default true
   */
  ssr?: boolean;
  /**
   * Base key for wagmi's state cookie (`<persistKey>.store`); SSR server and client must use the same one. It only
   * namespaces the cookie, which stays plaintext and unsigned.
   *
   * @default 'sodax'
   */
  persistKey?: string;
  /** Wagmi SSR hydration state — pass `tryCookieToInitialState()` to avoid disconnect flash on first load (Next.js only). */
  initialState?: WagmiState;
  /** Adds a WalletConnect connector when provided. */
  walletConnect?: WalletConnectParameters;
  /**
   * Adds "Email (Privy)" login as an EVM wallet. Build it with `privy()` from '@sodax/wallet-sdk-react/privy', which
   * needs `@privy-io/react-auth` installed; without it no Privy code is loaded.
   */
  privy?: PrivySource;
};

/** Opaque value returned by `privy()` from '@sodax/wallet-sdk-react/privy'. */
export type PrivySource = { readonly kind: 'privy' };

/** `@solana/wallet-adapter-react` provider settings. */
export type SolanaAdapterFields = {
  /** Auto-connect previously connected Solana wallet on mount. @default true */
  autoConnect?: boolean;
};

export type TonAdapterFields = {
  /** Public URL of the dApp's `tonconnect-manifest.json`. Required to connect a TON wallet. */
  manifestUrl?: string;
};

/** `@mysten/dapp-kit-react` provider settings. */
export type SuiAdapterFields = {
  autoConnect?: boolean;
  /** Default network for the dApp Kit instance. @default 'mainnet' */
  network?: 'mainnet' | 'testnet';
};

/**
 * The only place to edit when adding a chain type: every config type below derives from it. Keys must match
 * `ChainType`.
 */
export type ChainMeta = {
  EVM: { keys: EvmChainKey; entry: EvmChainEntry; defaults: EvmWalletDefaults; adapter: EvmAdapterFields };
  SOLANA: {
    keys: SolanaChainKey;
    entry: SolanaChainEntry;
    defaults: SolanaWalletDefaults;
    adapter: SolanaAdapterFields;
  };
  SUI: { keys: SuiChainKey; entry: SuiChainEntry; defaults: SuiWalletDefaults; adapter: SuiAdapterFields };
  NEAR: { keys: NearChainKey; entry: NearChainEntry; defaults: NearWalletDefaults; adapter: {} };
  STELLAR: { keys: StellarChainKey; entry: StellarChainEntry; defaults: StellarWalletDefaults; adapter: {} };
  BITCOIN: { keys: BitcoinChainKey; entry: BitcoinChainEntry; defaults: BitcoinWalletDefaults; adapter: {} };
  INJECTIVE: { keys: InjectiveChainKey; entry: InjectiveChainEntry; defaults: InjectiveWalletDefaults; adapter: {} };
  STACKS: { keys: StacksChainKey; entry: StacksChainEntry; defaults: StacksWalletDefaults; adapter: {} };
  TRON: { keys: TronChainKey; entry: TronChainEntry; defaults: TronWalletDefaults; adapter: {} };
  XRP: { keys: XrpChainKey; entry: XrpChainEntry; defaults: XrpWalletDefaults; adapter: {} };
  TON: { keys: TonChainKey; entry: TonChainEntry; defaults: TonWalletDefaults; adapter: TonAdapterFields };
  ZCASH: { keys: ZcashChainKey; entry: ZcashChainEntry; defaults: ZcashWalletDefaults; adapter: {} };
  CARDANO: { keys: CardanoChainKey; entry: CardanoChainEntry; defaults: CardanoWalletDefaults; adapter: {} };
};

/** Resolves a `ChainKey` to its `ChainType` via the runtime `baseChainInfo` map. */
export type ChainTypeOf<K extends ChainKey> = (typeof baseChainInfo)[K]['type'];

/**
 * Flattens `A & B`: TypeScript skips excess-property checks on intersections, so a stray `rpcUrl` in the EVM slot would
 * pass.
 */
type Merge<A, B> = { [K in keyof (A & B)]: (A & B)[K] };

export type ChainTypeConfig<T extends ChainType> = Merge<
  ChainMeta[T]['adapter'],
  {
    /** Overrides the `chainRegistry` defaults. */
    connectors?: IXConnector[];
    chains?: Partial<Record<ChainMeta[T]['keys'], ChainMeta[T]['entry']>>;
  }
>;

/** Per-chain-key entry shape — narrows by chain key via `baseChainInfo` lookup. */
export type ChainEntry<K extends ChainKey = ChainKey> = ChainMeta[ChainTypeOf<K>]['entry'];

export type WalletDefaultsByKey<K extends ChainKey> = ChainMeta[ChainTypeOf<K>]['defaults'];

export type EvmTypeConfig = ChainTypeConfig<'EVM'>;
export type SolanaTypeConfig = ChainTypeConfig<'SOLANA'>;
export type SuiTypeConfig = ChainTypeConfig<'SUI'>;
export type BitcoinTypeConfig = ChainTypeConfig<'BITCOIN'>;
export type StellarTypeConfig = ChainTypeConfig<'STELLAR'>;
export type InjectiveTypeConfig = ChainTypeConfig<'INJECTIVE'>;
export type NearTypeConfig = ChainTypeConfig<'NEAR'>;
export type StacksTypeConfig = ChainTypeConfig<'STACKS'>;
export type TronTypeConfig = ChainTypeConfig<'TRON'>;
export type XrpTypeConfig = ChainTypeConfig<'XRP'>;
export type TonTypeConfig = ChainTypeConfig<'TON'>;
export type ZcashTypeConfig = ChainTypeConfig<'ZCASH'>;
export type CardanoTypeConfig = ChainTypeConfig<'CARDANO'>;

/** Top-level config for `<SodaxWalletProvider>`. Omitted chain-type slots are not mounted. */
export type SodaxWalletConfig = {
  [T in ChainType]?: ChainTypeConfig<T>;
};
