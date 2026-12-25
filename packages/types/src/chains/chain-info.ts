/** What identifies a chain, without its token tables: importing from here keeps `tokens.ts` out of an app bundle. */

import { ChainKeys, CHAIN_KEYS, type ChainKey, type ChainType } from './chain-keys.js';

// Wormhole-based ids used only by the intent relay, not the chains' actual chain ids.
export const RelayChainIdMap = {
  [ChainKeys.AVALANCHE_MAINNET]: 6n,
  [ChainKeys.ARBITRUM_MAINNET]: 23n,
  [ChainKeys.BASE_MAINNET]: 30n,
  [ChainKeys.BSC_MAINNET]: 4n,
  [ChainKeys.INJECTIVE_MAINNET]: 19n,
  [ChainKeys.SONIC_MAINNET]: 146n,
  [ChainKeys.OPTIMISM_MAINNET]: 24n,
  [ChainKeys.POLYGON_MAINNET]: 5n,
  [ChainKeys.SOLANA_MAINNET]: 1n,
  [ChainKeys.SUI_MAINNET]: 21n,
  [ChainKeys.STELLAR_MAINNET]: 27n,
  [ChainKeys.HYPEREVM_MAINNET]: 26745n,
  [ChainKeys.LIGHTLINK_MAINNET]: 27756n,
  [ChainKeys.NEAR_MAINNET]: 15n,
  [ChainKeys.ETHEREUM_MAINNET]: 2n,
  [ChainKeys.REDBELLY_MAINNET]: 726564n,
  [ChainKeys.KAIA_MAINNET]: 27489n,
  [ChainKeys.STACKS_MAINNET]: 60n,
  [ChainKeys.HEDERA_MAINNET]: 18501n,
  // Tron settles through the MPC relay (MpcRelayChainMap), but this id still derives its hub wallets
  // and fills intent srcChain/dstChain.
  [ChainKeys.TRON_MAINNET]: 728126428n,
  [ChainKeys.ROBINHOOD_MAINNET]: 21071n,
  [ChainKeys.XRP_MAINNET]: 66n,
  [ChainKeys.MONAD_MAINNET]: 48n,
  [ChainKeys.TON_MAINNET]: 607n,
  [ChainKeys.ZCASH_MAINNET]: 133n,
  [ChainKeys.CARDANO_MAINNET]: 1815n,
  [ChainKeys.BITCOIN_MPC_MAINNET]: 322n,
} as const satisfies Record<ChainKey, bigint>;

export type IntentChainId = (typeof RelayChainIdMap)[keyof typeof RelayChainIdMap];
export const INTENT_CHAIN_IDS = Object.values(RelayChainIdMap);

export type IntentRelayChainId = (typeof RelayChainIdMap)[keyof typeof RelayChainIdMap];
export type IntentRelayChainIdMap = Record<ChainKey, IntentRelayChainId>;

export const IntentRelayChainIdToChainKey = new Map<IntentRelayChainId, ChainKey>(
  Object.entries(RelayChainIdMap).map(([chainKey, chainId]) => [chainId, chainKey as ChainKey]),
);

export type BaseChainInfo<T extends ChainType> = {
  name: string;
  key: ChainKey;
  chainId: string | number;
  type: T;
  mainnet: boolean;
  /** Default chain logo URL (hosted in @sodax/assets, see CHAIN_LOGO_BASE_URL). */
  logo: string;
  explorer: {
    baseUrl: string;
    txUrl: string;
    addressUrl: string;
    contractUrl: string;
  };
};

/** Chain logos from `@sodax/assets` on `main`; each is `${CHAIN_LOGO_BASE_URL}/<chainKey>.png`. */
export const CHAIN_LOGO_BASE_URL = 'https://raw.githubusercontent.com/gosodax/sodax-sdks/main/packages/assets/chain';

const chainLogo = (key: ChainKey): string => `${CHAIN_LOGO_BASE_URL}/${key}.png`;

export const baseChainInfo = {
  [ChainKeys.SONIC_MAINNET]: {
    name: 'Sonic',
    key: ChainKeys.SONIC_MAINNET,
    type: 'EVM',
    chainId: 146,
    mainnet: true,
    logo: chainLogo(ChainKeys.SONIC_MAINNET),
    explorer: {
      baseUrl: 'https://sonicscan.org/',
      txUrl: 'https://sonicscan.org/tx/',
      addressUrl: 'https://sonicscan.org/address/',
      contractUrl: 'https://sonicscan.org/address/',
    },
  },
  [ChainKeys.SOLANA_MAINNET]: {
    name: 'Solana',
    key: ChainKeys.SOLANA_MAINNET,
    type: 'SOLANA',
    chainId: 'solana',
    mainnet: true,
    logo: chainLogo(ChainKeys.SOLANA_MAINNET),
    explorer: {
      baseUrl: 'https://solscan.io/',
      txUrl: 'https://solscan.io/tx/',
      addressUrl: 'https://solscan.io/account/',
      contractUrl: 'https://solscan.io/account/',
    },
  },
  [ChainKeys.AVALANCHE_MAINNET]: {
    name: 'Avalanche',
    key: ChainKeys.AVALANCHE_MAINNET,
    type: 'EVM',
    chainId: 43_114,
    mainnet: true,
    logo: chainLogo(ChainKeys.AVALANCHE_MAINNET),
    explorer: {
      baseUrl: 'https://snowtrace.io/',
      txUrl: 'https://snowtrace.io/tx/',
      addressUrl: 'https://snowtrace.io/address/',
      contractUrl: 'https://snowtrace.io/address/',
    },
  },
  [ChainKeys.ARBITRUM_MAINNET]: {
    name: 'Arbitrum',
    key: ChainKeys.ARBITRUM_MAINNET,
    type: 'EVM',
    chainId: 42_161,
    mainnet: true,
    logo: chainLogo(ChainKeys.ARBITRUM_MAINNET),
    explorer: {
      baseUrl: 'https://arbiscan.io/',
      txUrl: 'https://arbiscan.io/tx/',
      addressUrl: 'https://arbiscan.io/address/',
      contractUrl: 'https://arbiscan.io/address/',
    },
  },
  [ChainKeys.BASE_MAINNET]: {
    name: 'Base',
    key: ChainKeys.BASE_MAINNET,
    type: 'EVM',
    chainId: 8453,
    mainnet: true,
    logo: chainLogo(ChainKeys.BASE_MAINNET),
    explorer: {
      baseUrl: 'https://basescan.org/',
      txUrl: 'https://basescan.org/tx/',
      addressUrl: 'https://basescan.org/address/',
      contractUrl: 'https://basescan.org/address/',
    },
  },
  [ChainKeys.OPTIMISM_MAINNET]: {
    name: 'Optimism',
    key: ChainKeys.OPTIMISM_MAINNET,
    type: 'EVM',
    chainId: 10,
    mainnet: true,
    logo: chainLogo(ChainKeys.OPTIMISM_MAINNET),
    explorer: {
      baseUrl: 'https://optimistic.etherscan.io/',
      txUrl: 'https://optimistic.etherscan.io/tx/',
      addressUrl: 'https://optimistic.etherscan.io/address/',
      contractUrl: 'https://optimistic.etherscan.io/address/',
    },
  },
  [ChainKeys.BSC_MAINNET]: {
    name: 'BNB Chain',
    key: ChainKeys.BSC_MAINNET,
    type: 'EVM',
    chainId: 56,
    mainnet: true,
    logo: chainLogo(ChainKeys.BSC_MAINNET),
    explorer: {
      baseUrl: 'https://bscscan.com/',
      txUrl: 'https://bscscan.com/tx/',
      addressUrl: 'https://bscscan.com/address/',
      contractUrl: 'https://bscscan.com/address/',
    },
  },
  [ChainKeys.POLYGON_MAINNET]: {
    name: 'Polygon',
    key: ChainKeys.POLYGON_MAINNET,
    type: 'EVM',
    chainId: 137,
    mainnet: true,
    logo: chainLogo(ChainKeys.POLYGON_MAINNET),
    explorer: {
      baseUrl: 'https://polygonscan.com/',
      txUrl: 'https://polygonscan.com/tx/',
      addressUrl: 'https://polygonscan.com/address/',
      contractUrl: 'https://polygonscan.com/address/',
    },
  },
  [ChainKeys.HYPEREVM_MAINNET]: {
    name: 'Hyper',
    key: ChainKeys.HYPEREVM_MAINNET,
    type: 'EVM',
    chainId: 999,
    mainnet: true,
    logo: chainLogo(ChainKeys.HYPEREVM_MAINNET),
    explorer: {
      baseUrl: 'https://hyperevmscan.io/',
      txUrl: 'https://hyperevmscan.io/tx/',
      addressUrl: 'https://hyperevmscan.io/address/',
      contractUrl: 'https://hyperevmscan.io/address/',
    },
  },
  [ChainKeys.LIGHTLINK_MAINNET]: {
    name: 'LightLink',
    key: ChainKeys.LIGHTLINK_MAINNET,
    type: 'EVM',
    chainId: 1890,
    mainnet: true,
    logo: chainLogo(ChainKeys.LIGHTLINK_MAINNET),
    explorer: {
      baseUrl: 'https://phoenix.lightlink.io/',
      txUrl: 'https://phoenix.lightlink.io/tx/',
      addressUrl: 'https://phoenix.lightlink.io/address/',
      contractUrl: 'https://phoenix.lightlink.io/address/',
    },
  },
  [ChainKeys.INJECTIVE_MAINNET]: {
    name: 'Injective',
    key: ChainKeys.INJECTIVE_MAINNET,
    type: 'INJECTIVE',
    chainId: 'injective-1',
    mainnet: true,
    logo: chainLogo(ChainKeys.INJECTIVE_MAINNET),
    explorer: {
      baseUrl: 'https://www.mintscan.io/injective/',
      txUrl: 'https://www.mintscan.io/injective/tx/',
      addressUrl: 'https://www.mintscan.io/injective/address/',
      contractUrl: 'https://www.mintscan.io/injective/wasm/contract/',
    },
  },
  [ChainKeys.STELLAR_MAINNET]: {
    name: 'Stellar',
    key: ChainKeys.STELLAR_MAINNET,
    type: 'STELLAR',
    chainId: 'stellar',
    mainnet: true,
    logo: chainLogo(ChainKeys.STELLAR_MAINNET),
    explorer: {
      baseUrl: 'https://stellar.expert/explorer/public/',
      txUrl: 'https://stellar.expert/explorer/public/tx/',
      addressUrl: 'https://stellar.expert/explorer/public/account/',
      contractUrl: 'https://stellar.expert/explorer/public/contract/',
    },
  },
  [ChainKeys.SUI_MAINNET]: {
    name: 'SUI',
    key: ChainKeys.SUI_MAINNET,
    type: 'SUI',
    chainId: 'sui',
    mainnet: true,
    logo: chainLogo(ChainKeys.SUI_MAINNET),
    explorer: {
      baseUrl: 'https://suivision.xyz/',
      txUrl: 'https://suivision.xyz/txblock/',
      addressUrl: 'https://suivision.xyz/account/',
      contractUrl: 'https://suivision.xyz/package/',
    },
  },
  [ChainKeys.NEAR_MAINNET]: {
    name: 'Near',
    key: ChainKeys.NEAR_MAINNET,
    type: 'NEAR',
    chainId: 'near',
    mainnet: true,
    logo: chainLogo(ChainKeys.NEAR_MAINNET),
    explorer: {
      baseUrl: 'https://nearblocks.io/',
      txUrl: 'https://nearblocks.io/txns/',
      addressUrl: 'https://nearblocks.io/address/',
      contractUrl: 'https://nearblocks.io/address/',
    },
  },
  [ChainKeys.ETHEREUM_MAINNET]: {
    name: 'Ethereum',
    key: ChainKeys.ETHEREUM_MAINNET,
    type: 'EVM',
    chainId: 1,
    mainnet: true,
    logo: chainLogo(ChainKeys.ETHEREUM_MAINNET),
    explorer: {
      baseUrl: 'https://etherscan.io/',
      txUrl: 'https://etherscan.io/tx/',
      addressUrl: 'https://etherscan.io/address/',
      contractUrl: 'https://etherscan.io/address/',
    },
  },
  [ChainKeys.REDBELLY_MAINNET]: {
    name: 'Redbelly',
    key: ChainKeys.REDBELLY_MAINNET,
    type: 'EVM',
    chainId: 151,
    mainnet: true,
    logo: chainLogo(ChainKeys.REDBELLY_MAINNET),
    explorer: {
      baseUrl: 'https://redbelly.routescan.io/',
      txUrl: 'https://redbelly.routescan.io/tx/',
      addressUrl: 'https://redbelly.routescan.io/address/',
      contractUrl: 'https://redbelly.routescan.io/address/',
    },
  },
  [ChainKeys.KAIA_MAINNET]: {
    name: 'Kaia',
    key: ChainKeys.KAIA_MAINNET,
    type: 'EVM',
    chainId: 8217,
    mainnet: true,
    logo: chainLogo(ChainKeys.KAIA_MAINNET),
    explorer: {
      baseUrl: 'https://klaytnfinder.io/',
      txUrl: 'https://klaytnfinder.io/tx/',
      addressUrl: 'https://klaytnfinder.io/account/',
      contractUrl: 'https://klaytnfinder.io/account/',
    },
  },
  [ChainKeys.STACKS_MAINNET]: {
    name: 'Stacks',
    key: ChainKeys.STACKS_MAINNET,
    type: 'STACKS',
    chainId: 'stacks',
    mainnet: true,
    logo: chainLogo(ChainKeys.STACKS_MAINNET),
    explorer: {
      baseUrl: 'https://explorer.hiro.so/',
      txUrl: 'https://explorer.hiro.so/txid/',
      addressUrl: 'https://explorer.hiro.so/address/',
      contractUrl: 'https://explorer.hiro.so/txid/',
    },
  },
  [ChainKeys.HEDERA_MAINNET]: {
    name: 'Hedera',
    key: ChainKeys.HEDERA_MAINNET,
    type: 'EVM',
    chainId: 295,
    mainnet: true,
    logo: chainLogo(ChainKeys.HEDERA_MAINNET),
    explorer: {
      baseUrl: 'https://hashscan.io/mainnet/',
      txUrl: 'https://hashscan.io/mainnet/transaction/',
      addressUrl: 'https://hashscan.io/mainnet/account/',
      contractUrl: 'https://hashscan.io/mainnet/contract/',
    },
  },
  [ChainKeys.TRON_MAINNET]: {
    name: 'Tron',
    key: ChainKeys.TRON_MAINNET,
    type: 'TRON',
    chainId: 728126428,
    mainnet: true,
    logo: chainLogo(ChainKeys.TRON_MAINNET),
    explorer: {
      baseUrl: 'https://tronscan.org/#/',
      txUrl: 'https://tronscan.org/#/transaction/',
      addressUrl: 'https://tronscan.org/#/address/',
      contractUrl: 'https://tronscan.org/#/contract/',
    },
  },
  [ChainKeys.ROBINHOOD_MAINNET]: {
    name: 'Robinhood Chain',
    key: ChainKeys.ROBINHOOD_MAINNET,
    type: 'EVM',
    chainId: 4663,
    mainnet: true,
    logo: chainLogo(ChainKeys.ROBINHOOD_MAINNET),
    explorer: {
      baseUrl: 'https://robinhoodchain.blockscout.com/',
      txUrl: 'https://robinhoodchain.blockscout.com/tx/',
      addressUrl: 'https://robinhoodchain.blockscout.com/address/',
      contractUrl: 'https://robinhoodchain.blockscout.com/address/',
    },
  },
  [ChainKeys.XRP_MAINNET]: {
    name: 'XRP Ledger',
    key: ChainKeys.XRP_MAINNET,
    type: 'XRP',
    // The relay's internal routing id for XRPL mainnet, not an EVM network id.
    chainId: 66,
    mainnet: true,
    logo: chainLogo(ChainKeys.XRP_MAINNET),
    explorer: {
      baseUrl: 'https://livenet.xrpl.org/',
      txUrl: 'https://livenet.xrpl.org/transactions/',
      addressUrl: 'https://livenet.xrpl.org/accounts/',
      contractUrl: 'https://livenet.xrpl.org/accounts/',
    },
  },
  [ChainKeys.MONAD_MAINNET]: {
    name: 'Monad',
    key: ChainKeys.MONAD_MAINNET,
    type: 'EVM',
    chainId: 143,
    mainnet: true,
    logo: chainLogo(ChainKeys.MONAD_MAINNET),
    explorer: {
      baseUrl: 'https://monadscan.com/',
      txUrl: 'https://monadscan.com/tx/',
      addressUrl: 'https://monadscan.com/address/',
      contractUrl: 'https://monadscan.com/address/',
    },
  },
  [ChainKeys.TON_MAINNET]: {
    name: 'TON',
    key: ChainKeys.TON_MAINNET,
    type: 'TON',
    // The relay's internal routing id for TON mainnet; TON has no numeric network id of its own here.
    chainId: 607,
    mainnet: true,
    logo: chainLogo(ChainKeys.TON_MAINNET),
    explorer: {
      baseUrl: 'https://tonviewer.com/',
      txUrl: 'https://tonviewer.com/transaction/',
      addressUrl: 'https://tonviewer.com/',
      contractUrl: 'https://tonviewer.com/',
    },
  },
  [ChainKeys.ZCASH_MAINNET]: {
    name: 'Zcash',
    key: ChainKeys.ZCASH_MAINNET,
    type: 'ZCASH',
    // The relay's internal routing id for Zcash mainnet.
    chainId: 133,
    mainnet: true,
    logo: chainLogo(ChainKeys.ZCASH_MAINNET),
    explorer: {
      baseUrl: 'https://mainnet.zcashexplorer.app/',
      txUrl: 'https://mainnet.zcashexplorer.app/transactions/',
      addressUrl: 'https://mainnet.zcashexplorer.app/address/',
      contractUrl: 'https://mainnet.zcashexplorer.app/address/',
    },
  },
  [ChainKeys.CARDANO_MAINNET]: {
    name: 'Cardano',
    key: ChainKeys.CARDANO_MAINNET,
    type: 'CARDANO',
    // The relay's internal routing id for Cardano (SLIP-44 ADA).
    chainId: 1815,
    mainnet: true,
    logo: chainLogo(ChainKeys.CARDANO_MAINNET),
    explorer: {
      baseUrl: 'https://cardanoscan.io/',
      txUrl: 'https://cardanoscan.io/transaction/',
      addressUrl: 'https://cardanoscan.io/address/',
      contractUrl: 'https://cardanoscan.io/address/',
    },
  },
  [ChainKeys.BITCOIN_MPC_MAINNET]: {
    name: 'Bitcoin',
    key: ChainKeys.BITCOIN_MPC_MAINNET,
    type: 'BITCOIN',
    // The relay's internal routing id for Bitcoin.
    chainId: 322,
    mainnet: true,
    logo: chainLogo(ChainKeys.BITCOIN_MPC_MAINNET),
    explorer: {
      baseUrl: 'https://mempool.space/',
      txUrl: 'https://mempool.space/tx/',
      addressUrl: 'https://mempool.space/address/',
      contractUrl: 'https://mempool.space/address/',
    },
  },
} as const satisfies Record<ChainKey, BaseChainInfo<ChainType>>;

type ChainKeysByType<T extends ChainType> = {
  [K in keyof typeof baseChainInfo]: (typeof baseChainInfo)[K]['type'] extends T ? K : never;
}[keyof typeof baseChainInfo];

/** EVM spokes settling via a spoke asset manager and the intent relay; excludes the hub and Monad (MPC relay, no spoke
 * contracts). */
export type EvmSpokeOnlyChainKey = Exclude<EvmChainKey, HubChainKey | MonadChainKey>;
export type EvmChainKey = ChainKeysByType<'EVM'>;
export type SonicChainKey = typeof ChainKeys.SONIC_MAINNET; // Sonic is EVM — narrowed via HUB_CHAIN_KEY where needed
export type SolanaChainKey = ChainKeysByType<'SOLANA'>;
export type StellarChainKey = ChainKeysByType<'STELLAR'>;
export type InjectiveChainKey = ChainKeysByType<'INJECTIVE'>;
export type SuiChainKey = ChainKeysByType<'SUI'>;
export type StacksChainKey = ChainKeysByType<'STACKS'>;
export type NearChainKey = ChainKeysByType<'NEAR'>;
export type BitcoinChainKey = ChainKeysByType<'BITCOIN'>;
export type TronChainKey = ChainKeysByType<'TRON'>;
export type XrpChainKey = ChainKeysByType<'XRP'>;
export type MonadChainKey = typeof ChainKeys.MONAD_MAINNET;
export type HederaChainKey = typeof ChainKeys.HEDERA_MAINNET;
export type TonChainKey = ChainKeysByType<'TON'>;
export type ZcashChainKey = ChainKeysByType<'ZCASH'>;
export type CardanoChainKey = ChainKeysByType<'CARDANO'>;

const filterChainKeysByType = <T extends ChainType>(type: T) =>
  CHAIN_KEYS.filter((key): key is ChainKeysByType<T> => baseChainInfo[key].type === type);

export const HUB_CHAIN_KEY = ChainKeys.SONIC_MAINNET;
export const EVM_CHAIN_KEYS = filterChainKeysByType('EVM');
export const EVM_CHAIN_KEYS_SET = new Set(EVM_CHAIN_KEYS);
export const EVM_SPOKE_ONLY_CHAIN_KEYS = EVM_CHAIN_KEYS.filter(
  (key): key is EvmSpokeOnlyChainKey => key !== HUB_CHAIN_KEY && key !== ChainKeys.MONAD_MAINNET,
);
export const EVM_SPOKE_ONLY_CHAIN_KEYS_SET = new Set(EVM_SPOKE_ONLY_CHAIN_KEYS);
export const SONIC_CHAIN_KEYS = [ChainKeys.SONIC_MAINNET] as const;
export const SONIC_CHAIN_KEYS_SET = new Set(SONIC_CHAIN_KEYS);
export const SOLANA_CHAIN_KEYS = filterChainKeysByType('SOLANA');
export const SOLANA_CHAIN_KEYS_SET = new Set(SOLANA_CHAIN_KEYS);
export const STELLAR_CHAIN_KEYS = filterChainKeysByType('STELLAR');
export const STELLAR_CHAIN_KEYS_SET = new Set(STELLAR_CHAIN_KEYS);
export const INJECTIVE_CHAIN_KEYS = filterChainKeysByType('INJECTIVE');
export const INJECTIVE_CHAIN_KEYS_SET = new Set(INJECTIVE_CHAIN_KEYS);
export const SUI_CHAIN_KEYS = filterChainKeysByType('SUI');
export const SUI_CHAIN_KEYS_SET = new Set(SUI_CHAIN_KEYS);
export const STACKS_CHAIN_KEYS = filterChainKeysByType('STACKS');
export const STACKS_CHAIN_KEYS_SET = new Set(STACKS_CHAIN_KEYS);
export const NEAR_CHAIN_KEYS = filterChainKeysByType('NEAR');
export const NEAR_CHAIN_KEYS_SET = new Set(NEAR_CHAIN_KEYS);
export const BITCOIN_CHAIN_KEYS = filterChainKeysByType('BITCOIN');
export const BITCOIN_CHAIN_KEYS_SET = new Set(BITCOIN_CHAIN_KEYS);
export const TRON_CHAIN_KEYS = filterChainKeysByType('TRON');
export const TRON_CHAIN_KEYS_SET = new Set(TRON_CHAIN_KEYS);
export const XRP_CHAIN_KEYS = filterChainKeysByType('XRP');
export const XRP_CHAIN_KEYS_SET = new Set(XRP_CHAIN_KEYS);
export const TON_CHAIN_KEYS = filterChainKeysByType('TON');
export const TON_CHAIN_KEYS_SET = new Set(TON_CHAIN_KEYS);
export const ZCASH_CHAIN_KEYS = filterChainKeysByType('ZCASH');
export const ZCASH_CHAIN_KEYS_SET = new Set(ZCASH_CHAIN_KEYS);
export const CARDANO_CHAIN_KEYS = filterChainKeysByType('CARDANO');
export const CARDANO_CHAIN_KEYS_SET = new Set(CARDANO_CHAIN_KEYS);

export type HubChainKey = typeof HUB_CHAIN_KEY;
export type HubChainType = 'EVM';
export type SpokeChainKey = (typeof CHAIN_KEYS)[number];
