/** Never import types from other packages in this file (shared types excepted). */

import type { Address, Hex, HttpUrl, RpcFailoverConfig, TxPollingConfig } from '../shared/shared.js';
import {
  sonicSupportedTokens,
  redbellySupportedTokens,
  solanaSupportedTokens,
  avalancheSupportedTokens,
  arbitrumSupportedTokens,
  baseSupportedTokens,
  optimismSupportedTokens,
  bscSupportedTokens,
  polygonSupportedTokens,
  hyperevmSupportedTokens,
  lightlinkSupportedTokens,
  injectiveSupportedTokens,
  bitcoinSupportedTokens,
  stellarSupportedTokens,
  suiSupportedTokens,
  iconSupportedTokens,
  nearSupportedTokens,
  ethereumSupportedTokens,
  kaiaSupportedTokens,
  stacksSupportedTokens,
  hederaSupportedTokens,
  tronSupportedTokens,
  robinhoodSupportedTokens,
  xrpSupportedTokens,
  monadSupportedTokens,
  tonSupportedTokens,
  zcashSupportedTokens,
  cardanoSupportedTokens,
  bitcoinMpcSupportedTokens,
} from './tokens.js';

import { ChainKeys, CHAIN_KEYS, type ChainKey, type ChainType } from './chain-keys.js';
import type { XToken } from './tokens.js';
export * from './chain-keys.js';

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
  [ChainKeys.ICON_MAINNET]: 1768124270n,
  [ChainKeys.HYPEREVM_MAINNET]: 26745n,
  [ChainKeys.LIGHTLINK_MAINNET]: 27756n,
  [ChainKeys.NEAR_MAINNET]: 15n,
  [ChainKeys.ETHEREUM_MAINNET]: 2n,
  [ChainKeys.BITCOIN_MAINNET]: 627463n,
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

/** MPC-relay withdraw-auth scheme; pins curve, signature wrapping and identity derivation so a client cannot mix them to
 * forge an identity: `0` EVM, `1` Tron, `2` ed25519, `3` XRP, `4` Aptos, `5` TON, `6` Zcash, `7` Cardano, `8` Bitcoin `signmessage` (BIP-137), `9` Bitcoin BIP-322 simple. */
export type MpcWithdrawScheme = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** A withdraw-auth message as the MPC relay takes it: numeric fields are u64 decimal strings. */
export type MpcWithdrawMessage = {
  to: Hex;
  data: Hex;
  nonce: string;
  chainId: string;
  sender: Hex;
};

export type MpcRelayChainInfo = {
  /** The relay's `srcChain` / `chain_id` for this chain; sent to the relay as a decimal string. */
  chainId: bigint;
  /** Scheme the relay expects a withdraw-auth signature from this chain to use. */
  withdrawScheme: MpcWithdrawScheme;
};

/** Per-chain identity for the MPC relay (NEAR chain signatures), counterpart of {@link RelayChainIdMap}. Deliberately
 * partial: membership is the definition — a chain listed here settles through the MPC relay and is tracked over its REST API. */
export const MpcRelayChainMap = {
  [ChainKeys.TRON_MAINNET]: { chainId: 728126428n, withdrawScheme: 1 },
  // Relay id 66 is an internal routing id, not XRPL's network id. Scheme 3 signs the RAW message hash and submits
  // the 33-byte 0xED pubkey, since ed25519 signatures cannot recover their signer like secp256k1.
  [ChainKeys.XRP_MAINNET]: { chainId: 66n, withdrawScheme: 3 },
  // Monad's relay id is 48 (a SODAX routing id; the EVM network id is 143). Scheme 0 is EIP-191
  // personal_sign over the raw message hash, recovered like any EVM signature.
  [ChainKeys.MONAD_MAINNET]: { chainId: 48n, withdrawScheme: 0 },
  // TON's relay id is 607 (a SODAX routing id). Scheme 5 is a TonConnect `signData` over a text line
  // embedding the message hash, submitted with the pubkey and the wallet's signing envelope.
  [ChainKeys.TON_MAINNET]: { chainId: 607n, withdrawScheme: 5 },
  // Zcash's relay id is 133. Scheme 6 is a Bitcoin-style `signmessage` over the hex text of the hash,
  // recovered to the hash160 identity a transparent address encodes.
  [ChainKeys.ZCASH_MAINNET]: { chainId: 133n, withdrawScheme: 6 },
  // Cardano's relay id is 1815 (SLIP-44 ADA; one id for every Cardano network). Scheme 7 is a CIP-30 `signData`
  // over the text `0x<hash>`, submitted with the wallet's COSE_Sign1 and COSE_Key.
  [ChainKeys.CARDANO_MAINNET]: { chainId: 1815n, withdrawScheme: 7 },
  // Bitcoin's relay id is 322. Scheme 9 is BIP-322 "simple" over the text `0x<hash>`; a wallet that answers a `bc1q`
  // request with a 65-byte BIP-137 signature is submitted under scheme 8 instead, which the relay accepts for P2WPKH.
  [ChainKeys.BITCOIN_MPC_MAINNET]: { chainId: 322n, withdrawScheme: 9 },
} as const satisfies Partial<Record<ChainKey, MpcRelayChainInfo>>;

export type MpcRelayChainKey = keyof typeof MpcRelayChainMap;

/** MPC-relay payout floor per chain/token (token decimals); SDK refuses payouts at or below it or for unlisted tokens, as the
 * relay releases nothing once its live fee reaches the amount (after the hub burn). Sized to the solver's assumed fee cap. */
export const MpcRelayPayoutMinimums: Readonly<Record<MpcRelayChainKey, Readonly<Record<string, bigint>>>> &
  Partial<Record<ChainKey, Readonly<Record<string, bigint>>>> = {
  [ChainKeys.TRON_MAINNET]: {
    [tronSupportedTokens.USDT.address]: 3_000_000n,
    [tronSupportedTokens.TRX.address]: 10_000_000n,
  },
  // XRPL releases have no relay fee. Unknown issuer addresses still fail closed.
  [ChainKeys.XRP_MAINNET]: {
    // The Robinhood stocks, derived from the token map so a listed stock cannot be left unpayable.
    ...Object.fromEntries(
      Object.values(xrpSupportedTokens)
        .filter(token => 'isRwa' in token)
        .map(token => [token.address, 0n]),
    ),
    [xrpSupportedTokens.XRP.address]: 0n,
    [xrpSupportedTokens.USDC.address]: 0n,
    [xrpSupportedTokens.RLUSD.address]: 0n,
  },
  // Monad releases are quoted 1:1. Explicit zero floors still reject unknown token addresses.
  [ChainKeys.MONAD_MAINNET]: {
    [monadSupportedTokens.MON.address.toLowerCase()]: 0n,
    [monadSupportedTokens.USDC.address.toLowerCase()]: 0n,
  },
  // USDT is capped at 3 USDT by the relay release-fee model. Native TON has no release fee.
  [ChainKeys.TON_MAINNET]: {
    [tonSupportedTokens.TON.address]: 0n,
    [tonSupportedTokens.USDT.address]: 3_000_000n,
  },
  [ChainKeys.ZCASH_MAINNET]: { [zcashSupportedTokens.ZEC.address]: 100_000n },
  [ChainKeys.CARDANO_MAINNET]: { [cardanoSupportedTokens.ADA.address]: 0n },
  // The relay's BTC withdraw fee (2,000 sat); a payout at or below it releases nothing.
  [ChainKeys.BITCOIN_MPC_MAINNET]: { [bitcoinMpcSupportedTokens.BTC.address]: 2_000n },
};

/** Smallest payout the relay releases, by chain and token address. The amount may equal this floor. */
export const MpcRelayPayoutFloors: Partial<Record<ChainKey, Readonly<Record<string, bigint>>>> = {
  [ChainKeys.CARDANO_MAINNET]: { [cardanoSupportedTokens.ADA.address]: 1_000_000n },
  // The relay refuses a burn that does not cover its fee plus the 546-sat dust output.
  [ChainKeys.BITCOIN_MPC_MAINNET]: { [bitcoinMpcSupportedTokens.BTC.address]: 2_546n },
};

export const IntentRelayChainIdToChainKey = new Map<IntentRelayChainId, ChainKey>(
  Object.entries(RelayChainIdMap).map(([chainKey, chainId]) => [chainId, chainKey as ChainKey]),
);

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
  [ChainKeys.ICON_MAINNET]: {
    name: 'ICON',
    key: ChainKeys.ICON_MAINNET,
    type: 'ICON',
    chainId: '0x1.icon',
    mainnet: true,
    logo: chainLogo(ChainKeys.ICON_MAINNET),
    explorer: {
      baseUrl: 'https://tracker.icon.community/',
      txUrl: 'https://tracker.icon.community/transaction/',
      addressUrl: 'https://tracker.icon.community/address/',
      contractUrl: 'https://tracker.icon.community/contract/',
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
  [ChainKeys.BITCOIN_MAINNET]: {
    name: 'Bitcoin (Bound)',
    key: ChainKeys.BITCOIN_MAINNET,
    type: 'BITCOIN',
    chainId: 'bitcoin',
    mainnet: true,
    logo: chainLogo(ChainKeys.BITCOIN_MAINNET),
    explorer: {
      baseUrl: 'https://mempool.space/',
      txUrl: 'https://mempool.space/tx/',
      addressUrl: 'https://mempool.space/address/',
      contractUrl: 'https://mempool.space/address/',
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
    type: 'BITCOIN_MPC',
    // The relay's internal routing id for Bitcoin; RadFi Bitcoin keeps its own key and id.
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
 * contracts). Intersected with keyof spokeChainConfig so it can index the config. */
export type EvmSpokeOnlyChainKey = Exclude<EvmChainKey, HubChainKey | MonadChainKey> & keyof typeof spokeChainConfig;
export type EvmChainKey = ChainKeysByType<'EVM'>;
export type SonicChainKey = typeof ChainKeys.SONIC_MAINNET; // Sonic is EVM — narrowed via HUB_CHAIN_KEY where needed
export type SolanaChainKey = ChainKeysByType<'SOLANA'>;
export type StellarChainKey = ChainKeysByType<'STELLAR'>;
export type InjectiveChainKey = ChainKeysByType<'INJECTIVE'>;
export type IconChainKey = ChainKeysByType<'ICON'>;
export type SuiChainKey = ChainKeysByType<'SUI'>;
export type StacksChainKey = ChainKeysByType<'STACKS'>;
export type NearChainKey = ChainKeysByType<'NEAR'> & keyof typeof spokeChainConfig;
export type BitcoinChainKey = ChainKeysByType<'BITCOIN'>;
export type TronChainKey = ChainKeysByType<'TRON'>;
export type XrpChainKey = ChainKeysByType<'XRP'>;
export type MonadChainKey = typeof ChainKeys.MONAD_MAINNET;
export type HederaChainKey = typeof ChainKeys.HEDERA_MAINNET;
export type TonChainKey = ChainKeysByType<'TON'>;
export type ZcashChainKey = ChainKeysByType<'ZCASH'>;
export type CardanoChainKey = ChainKeysByType<'CARDANO'>;
export type BitcoinMpcChainKey = ChainKeysByType<'BITCOIN_MPC'>;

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
export const ICON_CHAIN_KEYS = filterChainKeysByType('ICON');
export const ICON_CHAIN_KEYS_SET = new Set(ICON_CHAIN_KEYS);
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
export const BITCOIN_MPC_CHAIN_KEYS = filterChainKeysByType('BITCOIN_MPC');
export const BITCOIN_MPC_CHAIN_KEYS_SET = new Set(BITCOIN_MPC_CHAIN_KEYS);

export type HubChainKey = typeof HUB_CHAIN_KEY;
export type HubChainType = 'EVM';
export type SpokeChainKey = (typeof CHAIN_KEYS)[number];

export type BaseSpokeChainConfig<T extends ChainType> = {
  chain: BaseChainInfo<T>;
  addresses: { [key: string]: string };
  supportedTokens: Record<string, XToken>;
  nativeToken: string;
  bnUSD: string;
  pollingConfig: TxPollingConfig;
};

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

export type HubConfig = {
  chain: BaseChainInfo<'EVM'> & { key: HubChainKey };
  addresses: {
    assetManager: Address;
    hubWallet: Address;
    xTokenManager: Address;
    icxMigration: Address;
    balnSwap: Address;
    sodaToken: Address;
    sodaVault: Address;
    stakedSoda: Address;
    xSoda: Address;
    stakingRouter: Address;
    walletRouter: Address;
  };
  nativeToken: Address;
  wrappedNativeToken: Address;
  rpcUrl: string;
} & BaseSpokeChainConfig<'EVM'> &
  RpcFailoverConfig;

export type EvmSpokeChainConfig = BaseSpokeChainConfig<'EVM'> & {
  addresses: {
    assetManager: Address;
    connection: Address;
  };
  nativeToken: string;
  rpcUrl: string;
};

/** Hedera rides the shared EVM spoke; the mirror node answers what its JSON-RPC cannot, such as HTS token associations. */
export type HederaSpokeChainConfig = EvmSpokeChainConfig & {
  /** Hedera mirror node REST base URL, without `/api/v1`. The SDK falls back to the public mainnet node. */
  mirrorNodeUrl?: string;
};

export type SonicSpokeChainConfig = BaseSpokeChainConfig<'EVM'> & {
  addresses: {
    walletRouter: Address;
    wrappedSonic: Address;
  };
  nativeToken: Address;
  rpcUrl: string;
} & RpcFailoverConfig;

export type SolanaChainConfig = BaseSpokeChainConfig<'SOLANA'> & {
  addresses: {
    assetManager: string;
    connection: string;
    xTokenManager: string;
    rateLimit: string;
  };
  rpcUrl: string;
  walletAddress: string;
  nativeToken: string;
  gasPrice: string;
};

export type StellarAssetTrustline = {
  assetCode: string;
  contractId: string;
  assetIssuer: string;
};

export type StellarSpokeChainConfig = BaseSpokeChainConfig<'STELLAR'> & {
  addresses: {
    assetManager: string;
    connection: string;
    xTokenManager: string;
    rateLimit: string;
  };
  horizonRpcUrl: string;
  sorobanRpcUrl: string;
  trustlineConfigs: StellarAssetTrustline[];
  priorityFee: string;
  baseFee: string;
};

export const BOUND_API_HOST = 'https://svc.bound.exchange/api';

/** Auth/transactions hosts per Bound api host (absent → the api host). Kept out of `spokeChainConfig` because `deepMerge`
 * would let an `apiUrl`-only override inherit them and straddle environments. */
export const BOUND_COMPANION_HOSTS: Record<string, { auth?: string; transactions?: string }> = {
  [BOUND_API_HOST]: {
    auth: 'https://auth.bound.exchange/api',
    transactions: 'https://api.radfi.co/api',
  },
};

/** Hosts Bound will retire; `RadfiProvider` refuses to construct with one. No replacement is stored: it depends on which
 * family the host was configured for. */
export const DEPRECATED_BOUND_HOSTS: readonly string[] = ['https://api.bound.exchange/api'];

export type BitcoinSpokeChainConfig = BaseSpokeChainConfig<'BITCOIN'> & {
  addresses: {
    assetManager: string;
  };
  rpcUrl: string;
  network: string;
  radfi: {
    apiUrl: string;
    /** `/auth/*` + `/wallets/*`. Unset resolves via {@link BOUND_COMPANION_HOSTS}[`apiUrl`], then `apiUrl`. */
    authUrl?: string;
    /** `/transactions/*`. Unset resolves via {@link BOUND_COMPANION_HOSTS}[`apiUrl`], then `apiUrl`. */
    transactionsUrl?: string;
    umsUrl: string;
    apiKey: string;
    accessToken: string;
    refreshToken: string;
    walletMode?: 'USER' | 'TRADING';
  };
};

export type InjectiveNetworkEnv = 'TestNet' | 'DevNet' | 'Mainnet';
export type InjectiveSpokeChainConfig = BaseSpokeChainConfig<'INJECTIVE'> & {
  rpcUrl: string;
  walletAddress: string;
  addresses: {
    assetManager: string;
    connection: string;
    xTokenManager: string;
    rateLimit: string;
  };
  nativeToken: string;
  prefix: string;
  gasPrice: string;
  isBrowser: boolean;
  networkId: string;
  network: InjectiveNetworkEnv;
};

export type SuiSpokeChainConfig = BaseSpokeChainConfig<'SUI'> & {
  addresses: {
    assetManager: string;
    assetManagerConfigId: string;
    connection: string;
    xTokenManager: string;
    rateLimit: string;
  };
  /** gRPC-web endpoint. Mysten's public fullnodes stopped serving JSON-RPC in July 2026; `sui-node` drops it in October 2026. */
  grpc_url: string;
  /** @deprecated Use `grpc_url`. Still honored and wins over `grpc_url` when set; a `sui-node` serves gRPC-web on the same
   * origin, so only JSON-RPC-only providers need a change. */
  rpc_url?: string;
};

export type NearSpokeChainConfig = BaseSpokeChainConfig<'NEAR'> & {
  addresses: {
    assetManager: string;
    connection: string;
    rateLimit: string;
    intentFiller: string;
  };
  rpcUrl: string;
};

/** For chains settling via the MPC relay (see `MpcRelayChainMap`): deposits pay a shared reserve and are tracked over the
 * relay's REST API instead of submitted as a packet. */
export type MpcRelayChainConfig = {
  /** MPC relay REST endpoint (notify + deposit-address), distinct from the intent relay. */
  mpcRelayApiEndpoint: HttpUrl;
  addresses: {
    /** MPC-relay reserve. Memo-mode deposits pay it directly; address-mode deposits are swept into it. */
    reserve: string;
  };
};

export type TronSpokeChainConfig = BaseSpokeChainConfig<'TRON'> &
  MpcRelayChainConfig & {
    rpcUrl: string;
  };

export type XrpSpokeChainConfig = BaseSpokeChainConfig<'XRP'> &
  MpcRelayChainConfig & {
    rpcUrl: string;
  };

export type TonSpokeChainConfig = BaseSpokeChainConfig<'TON'> &
  MpcRelayChainConfig & {
    /** toncenter v2 JSON-RPC endpoint. */
    rpcUrl: string;
  };

export type ZcashSpokeChainConfig = BaseSpokeChainConfig<'ZCASH'> &
  MpcRelayChainConfig & {
    /** Zcash JSON-RPC with address indexing (`getaddressutxos`) — building a deposit needs it. */
    rpcUrl: string;
  };

export type CardanoSpokeChainConfig = BaseSpokeChainConfig<'CARDANO'> &
  MpcRelayChainConfig & {
    /** Koios REST base URL, used to read the account's UTXOs, the tip and the protocol parameters. */
    rpcUrl: string;
  };

export type BitcoinMpcSpokeChainConfig = BaseSpokeChainConfig<'BITCOIN_MPC'> &
  MpcRelayChainConfig & {
    /** Esplora REST base URL: UTXOs, fee estimates, broadcast and confirmation status. */
    rpcUrl: string;
  };

/** Monad: an EVM chain settling through the MPC relay in address mode (per-deposit derived EOAs). */
export type MonadSpokeChainConfig = BaseSpokeChainConfig<'EVM'> &
  MpcRelayChainConfig & {
    rpcUrl: string;
  };

export type SpokeChainConfig =
  | BitcoinMpcSpokeChainConfig
  | CardanoSpokeChainConfig
  | ZcashSpokeChainConfig
  | TonSpokeChainConfig
  | MonadSpokeChainConfig
  | XrpSpokeChainConfig
  | HederaSpokeChainConfig
  | EvmSpokeChainConfig
  | SonicSpokeChainConfig
  | InjectiveSpokeChainConfig
  | IconSpokeChainConfig
  | SuiSpokeChainConfig
  | StellarSpokeChainConfig
  | BitcoinSpokeChainConfig
  | SolanaChainConfig
  | StacksSpokeChainConfig
  | NearSpokeChainConfig
  | TronSpokeChainConfig;

export type GetSpokeChainConfigType<T extends SpokeChainKey> = T extends SonicChainKey
  ? SonicSpokeChainConfig
  : T extends MonadChainKey
    ? MonadSpokeChainConfig
    : T extends HederaChainKey
      ? HederaSpokeChainConfig
      : GetChainType<T> extends 'EVM'
        ? EvmSpokeChainConfig
        : GetChainType<T> extends 'SOLANA'
          ? SolanaChainConfig
          : GetChainType<T> extends 'STELLAR'
            ? StellarSpokeChainConfig
            : GetChainType<T> extends 'ICON'
              ? IconSpokeChainConfig
              : GetChainType<T> extends 'SUI'
                ? SuiSpokeChainConfig
                : GetChainType<T> extends 'INJECTIVE'
                  ? InjectiveSpokeChainConfig
                  : GetChainType<T> extends 'NEAR'
                    ? NearSpokeChainConfig
                    : GetChainType<T> extends 'STACKS'
                      ? StacksSpokeChainConfig
                      : GetChainType<T> extends 'BITCOIN'
                        ? BitcoinSpokeChainConfig
                        : GetChainType<T> extends 'TRON'
                          ? TronSpokeChainConfig
                          : GetChainType<T> extends 'XRP'
                            ? XrpSpokeChainConfig
                            : GetChainType<T> extends 'TON'
                              ? TonSpokeChainConfig
                              : GetChainType<T> extends 'ZCASH'
                                ? ZcashSpokeChainConfig
                                : GetChainType<T> extends 'CARDANO'
                                  ? CardanoSpokeChainConfig
                                  : GetChainType<T> extends 'BITCOIN_MPC'
                                    ? BitcoinMpcSpokeChainConfig
                                    : SpokeChainConfig;

export type IconAddress = `hx${string}` | `cx${string}`;
export type IconSpokeChainConfig = BaseSpokeChainConfig<'ICON'> & {
  rpcUrl: string;
  debugRpcUrl: string;
  addresses: {
    assetManager: IconAddress;
    connection: IconAddress;
    rateLimit: IconAddress;
    wICX: `cx${string}`;
  };
  nid: Hex;
};

export type StacksSpokeChainConfig = BaseSpokeChainConfig<'STACKS'> & {
  addresses: {
    assetManager: string;
    connection: string;
    rateLimit: string;
    xTokenManager: string;
  };
  rpcUrl: string;
  nativeToken: string;
};

export const spokeChainConfig = {
  [ChainKeys.SONIC_MAINNET]: {
    chain: baseChainInfo[ChainKeys.SONIC_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://rpc.soniclabs.com',
    addresses: {
      walletRouter: '0xC67C3e55c665E78b25dc9829B3Aa5af47d914733',
      wrappedSonic: '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '0xE801CA34E19aBCbFeA12025378D19c4FBE250131',
    supportedTokens: sonicSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 500,
      maxTimeoutMs: 30_000,
    },
  } as const satisfies SonicSpokeChainConfig,
  [ChainKeys.REDBELLY_MAINNET]: {
    chain: baseChainInfo[ChainKeys.REDBELLY_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://governors.mainnet.redbelly.network',
    addresses: {
      assetManager: '0x39E77f86C1B1f3fbAb362A82b49D2E86C09659B4',
      connection: '0x88F03d1b4e84FB6ED54dFFadc609D724E324Ab02',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0xF4f7dC27c17470a26d0de9039Cf0EA5045F100E8',
    supportedTokens: redbellySupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.SOLANA_MAINNET]: {
    addresses: {
      assetManager: 'AnCCJjheynmGqPp6Vgat9DTirGKD4CtQzP8cwTYV8qKH',
      connection: 'GxS8i6D9qQjbSeniD487CnomUxU2pXt6V8P96T6MkUXB',
      rateLimit: '2Vyy3A3Teju2EMCkdnappEeWqBXyAaF5V2WsrU4hDtsk',
      xTokenManager: '',
    },
    chain: baseChainInfo[ChainKeys.SOLANA_MAINNET] satisfies BaseChainInfo<'SOLANA'>,
    nativeToken: '11111111111111111111111111111111' as const,
    bnUSD: '3rSPCLNEF7Quw4wX8S1NyKivELoyij8eYA2gJwBgt4V5',
    supportedTokens: solanaSupportedTokens,
    gasPrice: '500000',
    rpcUrl: 'https://api.mainnet-beta.solana.com',
    walletAddress: '',
    pollingConfig: {
      pollingIntervalMs: 750,
      maxTimeoutMs: 15_000, // aligns with blockhash expiry timeout.
    },
  } as const satisfies SolanaChainConfig,
  [ChainKeys.AVALANCHE_MAINNET]: {
    chain: baseChainInfo[ChainKeys.AVALANCHE_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://api.avax.network/ext/bc/C/rpc',
    addresses: {
      assetManager: '0x5bDD1E1C5173F4c912cC919742FB94A55ECfaf86',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x6958a4CBFe11406E2a1c1d3a71A1971aD8B3b92F',
    supportedTokens: avalancheSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 500,
      maxTimeoutMs: 30_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.ARBITRUM_MAINNET]: {
    chain: baseChainInfo[ChainKeys.ARBITRUM_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    addresses: {
      assetManager: '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0xA256dd181C3f6E5eC68C6869f5D50a712d47212e',
    supportedTokens: arbitrumSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.BASE_MAINNET]: {
    chain: baseChainInfo[ChainKeys.BASE_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://mainnet.base.org',
    addresses: {
      assetManager: '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0xAcfab3F31C0a18559D78556BBf297EC29c6cf8aa',
    supportedTokens: baseSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.OPTIMISM_MAINNET]: {
    chain: baseChainInfo[ChainKeys.OPTIMISM_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://mainnet.optimism.io',
    addresses: {
      assetManager: '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0xF4f7dC27c17470a26d0de9039Cf0EA5045F100E8',
    supportedTokens: optimismSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 12_000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.BSC_MAINNET]: {
    chain: baseChainInfo[ChainKeys.BSC_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://56.rpc.thirdweb.com',
    addresses: {
      assetManager: '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3',
      connection: '0xA143488cDc5B74B366231E6A4d5a55A2D9Dc8484',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x8428FedC020737a5A2291F46cB1B80613eD71638',
    supportedTokens: bscSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.POLYGON_MAINNET]: {
    chain: baseChainInfo[ChainKeys.POLYGON_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://polygon-rpc.com',
    addresses: {
      assetManager: '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x39E77f86C1B1f3fbAb362A82b49D2E86C09659B4',
    supportedTokens: polygonSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 2000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.HYPEREVM_MAINNET]: {
    chain: baseChainInfo[ChainKeys.HYPEREVM_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://rpc.hyperliquid.xyz/evm',
    addresses: {
      assetManager: '0xAfd6A6e4287A511D3BAAd013093815268846FBb7',
      connection: '0xA143488cDc5B74B366231E6A4d5a55A2D9Dc8484',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x506Ba7C8d91dAdf7a91eE677a205D9687b751579',
    supportedTokens: hyperevmSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 500,
      maxTimeoutMs: 30_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.LIGHTLINK_MAINNET]: {
    chain: baseChainInfo[ChainKeys.LIGHTLINK_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://replicator.phoenix.lightlink.io/rpc/v1',
    addresses: {
      assetManager: '0x4A1C82744cDDeE675A255fB289Cb0917A482e7C7',
      connection: '0x6D2126DB97dd88AfA85127253807D04A066b6746',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x36134A03dcD03Bbe858B8F7ED28a71AAC608F9E7',
    supportedTokens: lightlinkSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.INJECTIVE_MAINNET]: {
    addresses: {
      assetManager: 'inj1dg6tm62uup53wn2kn97caeqfwt0sukx3qjk8rw',
      connection: 'inj1eexvfglsptxwfj9hft96xcnsdrvr7d7dalcm8w',
      rateLimit: 'inj1x8p2h56edcdrm9tzx7a7zkwe0l334klgrxpqyk',
      xTokenManager: '',
    },
    chain: baseChainInfo[ChainKeys.INJECTIVE_MAINNET] satisfies BaseChainInfo<'INJECTIVE'>,
    nativeToken: 'inj' as const,
    bnUSD: 'factory/inj1d036ftaatxpkqsu9hja8r24rv3v33chz3appxp/bnUSD',
    networkId: 'injective-1',
    supportedTokens: injectiveSupportedTokens,
    gasPrice: '500000000inj',
    network: 'Mainnet',
    prefix: 'inj',
    isBrowser: false,
    rpcUrl: 'https://injective-rpc.publicnode.com:443',
    walletAddress: '',
    pollingConfig: {
      pollingIntervalMs: 750,
      maxTimeoutMs: 45_000,
    },
  } as const satisfies InjectiveSpokeChainConfig,
  [ChainKeys.BITCOIN_MAINNET]: {
    addresses: {
      assetManager: 'bc1pcz4pyrfgv7v6tx8a404mafyvt73cnm80yuv8tqwrywxmqxpja8ys4pjyl5',
    },
    chain: baseChainInfo[ChainKeys.BITCOIN_MAINNET] satisfies BaseChainInfo<'BITCOIN'>,
    bnUSD: 'no',
    // Must equal bitcoinSupportedTokens.BTC.address: isNativeToken compares a token's `address`
    // against this value, so a symbol here classifies native BTC as a contract token.
    nativeToken: '0:0' as const,
    supportedTokens: bitcoinSupportedTokens,
    radfi: {
      walletMode: 'TRADING',
      // authUrl / transactionsUrl are intentionally absent: see BOUND_COMPANION_HOSTS.
      apiUrl: BOUND_API_HOST,
      apiKey: '',
      umsUrl: 'https://api.ums.bound.exchange/api',
      accessToken: '',
      refreshToken: '',
    },
    network: 'MAINNET',
    rpcUrl: 'https://mempool.space/api',
    pollingConfig: {
      pollingIntervalMs: 60_000,
      maxTimeoutMs: 3_600_000,
    },
  } as const satisfies BitcoinSpokeChainConfig,
  [ChainKeys.STELLAR_MAINNET]: {
    addresses: {
      connection: 'CDFQDDPUPAM3XPGORHDOEFRNLMKOH3N3X6XTXNLSXJQXIU3RVCM3OPEP',
      assetManager: 'CCGF33A4CO6D3BXFEKPXVCFCZBK76I3AQOZK6KIKRPAWAZR3632WHCJ3',
      xTokenManager: '',
      rateLimit: 'CB6G3ULISTTBPXUN3BI6ADHQGWJEN7BPQINHL45TCB6TDFM5QWU24HAY',
    },
    trustlineConfigs: [
      {
        assetCode: 'USDC',
        contractId: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
        assetIssuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
      },
      {
        assetCode: 'bnUSD',
        contractId: 'CD6YBFFWMU2UJHX2NGRJ7RN76IJVTCC7MRA46DUBXNB7E6W7H7JRJ2CX',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SODA',
        contractId: 'CAH5LKJC2ZB4RVUVEVL2QWJWNJLHQE2UF767ILLQ5EQ4O3OURR2XIUGM',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'sodaETH',
        contractId: 'CDK5EWVTZLGSLI6D5OSES7XUKWZUKBXDRNOWUVDNPP5RJRP5EYWCW7SL',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'sodaBTC',
        contractId: 'CD6XWBW74YVFDQQYUM2GALCULMA5MAWGP6NTCWF3ZYXP4Z7MEVY4JKBX',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'sodaBNB',
        contractId: 'CCXTXZAFLVNTMORVWYB6BGL7YEW3U3ONDAL2FGBRGDUQH7AGANVQPRS6',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      // v3.2.0 direct-wrapped spoke assets
      {
        assetCode: 'ETH',
        contractId: 'CCC6TZWLAHZT2NRVEEOZRPVLUKWVJVKZ3TM347DCCO2QBWNAA5MHROSJ',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'BTC',
        contractId: 'CBSKI7SY2AP6IIN7IBROZP2CJES67ARMHQYZWT7A7PKH67KGDK2DIRMA',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'BNB',
        contractId: 'CC6C3QCSK3WYM2ZENQ5MHA3QPNAKYOZFAGWH5PPU3MVDE3C2YNS7CHMF',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SOL',
        contractId: 'CB5YRZTKA37DND672WZZXI3BQ66P4PQEJ6VQA3TDG2YLUAGADBP2VCUR',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SUI',
        contractId: 'CBAIKWGVYLCCXGW3CSIXE7JCNNVLBAA6UWMOHMEI5FO4UEXB3BZBMT2W',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'AVAX',
        contractId: 'CC246EHXEDAC7ASKQ7SIFAJCBVDTV35EH4I75KM4ZELVRH5YJFRABWIW',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'INJ',
        contractId: 'CATSVDWZE26QQLX552CMFJHO2MXDEXM7NSW32WP5FU2FFURNAFEUQSAO',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'POL',
        contractId: 'CBEFOLE2WVJDQ2O2S3HHV6VTUE5RU4DTLSMMRBSB4AWGJPXBWFKK2PKW',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'HYPE',
        contractId: 'CDOQFNKW6B3PBPTLNRQSQVAYUA7HFWGGR7TB5BC5PMZ4HU2M2XGPMGTE',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'NEAR',
        contractId: 'CCOJZW4X77T4DNJLV7F6DWKTHDWUS7MRFBZP6BZXT3ZYQFMYDVFVS4EK',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'HBAR',
        contractId: 'CCFYC6XGCC6ONVVM7FIAD3Q5KAJUXUDEXLQCQUKP6LN2AKVOGKUQ3JOY',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'USDS',
        contractId: 'CC552JLYIJROE24VZFSMO7GBKQOOIQ6R52E3VQSQYC7NMFYAVMC7GQHS',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SPCX',
        contractId: 'CAI4HHAYO57QICZOZ4JF7R66RLGJRD7BGTX7H6MILCITVEYYEFRYFISK',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'NVDA',
        contractId: 'CCQFCT4FHJURUQ4RQA4NHYW5GQRHCBDXF33ADXZRTDTDVGKOJO3ZPEMY',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'GME',
        contractId: 'CAPSLSLCTFOZM22SUIPQENMM54T24GTDRHZ5STYAO6EYMK5GGGYVKWBX',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'MSTR',
        contractId: 'CAFQQXZSECLJNU76OS2OKLJQJBQHYJCVAYZJ4KGEN7VHXH5BTGNLVQND',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'AAPL',
        contractId: 'CAZSFDNSSR2RKJ2LIIB2Y4G4WOSYYKC4646EUJ63PQLDDHOVQYZ4HDTK',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'TSLA',
        contractId: 'CARLFQDI2S2FSYFB47AZLKGUFZVGBEUVNW77SCJHHHGL2KPGT3TN5PAB',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'MU',
        contractId: 'CBPTKA32BTUEX4VFAER6AUFWQZCWJKQAMLV2PMFFN7EHLGLJN4JWIZ3F',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SNDK',
        contractId: 'CDXNTHFMGQM33UGQBSLZI3BV5UWW62QGZLCEKOXJKMFN2W3KQZKE3LTQ',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SPY',
        contractId: 'CD3ZMWOS4PZS2RQITEHBOTS27DTDP4QKOK7IEO5IB64GQKHRJYTVL3SW',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'QQQ',
        contractId: 'CC7DQX43J2KBK5MJACQWTNHENIYB5GUVCFXGDKQWDLUWA4VKLOOU5PWB',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SGOV',
        contractId: 'CBQMRO2JTUJ6NXVBQ3XGJV34PDTXR34DD74TLLRCW5SV2CV2NN2VDMLH',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'USO',
        contractId: 'CCFRCTIW5EK2OK626V6C4YRTJCKACIRDI2GHOKWM57ZXACK2ZTWWWLC7',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SLV',
        contractId: 'CBY3U32O5T2B555HNJLX6C6HW3O2FLRSJGH472UOOHT6H6ZMGMSSZTLW',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'GOOGL',
        contractId: 'CCZLQHO22HLQARS26KNSJ4DU3FCFG45VG6RZQOQDQ4MHTSUVGRX57VWD',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'AMZN',
        contractId: 'CBN6JFMCVKXOIRRERGPH7CGY7RIIHGRLVSFJCD3KBMYSUEZAQR3MJ7TF',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'MSFT',
        contractId: 'CA53FXC2RF3BNIGLCPE3PNS3SZ2AONVRKH46AIHPEJOA54LGI2DYSOAD',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'META',
        contractId: 'CA4AXIRO72PC566XUIYVN2365347I7TVGYULXW7QDVCIXBOEFFRXGP67',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'CRCL',
        contractId: 'CDMRGHCY23UVTFYYW6U2NBYGME2VVPDO6OJXLZMM7FNGVFX3V42SAA4C',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'COIN',
        contractId: 'CAKCNNQFIYAQBU7RXWPW3ZH4IWDXGMXUB6WTGCEZSI2EZ6WSTCCCEFHO',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'PLTR',
        contractId: 'CC3EVVVQAB2BZFAJHPZWVRANTVVS37OJXNJKR2DVPAMG5FOYRPIIGCEV',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'TSM',
        contractId: 'CBZFBO44J4RSRZZ7PT7BHLLID6L7C4HL77YLVFCNIIXZQKVLNL6VEAD6',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'AMD',
        contractId: 'CCIE4OXPJUPLNRLGAENNSDEZTQUXTXKAPU322Z3HMATZSR2S2DAAGYQD',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'INTC',
        contractId: 'CBD7GPTTHNFWBX7CYOM7O3N2TCZIAYT6FT4LCAXKX4JCZ3ZJL2IF7E4B',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'BABA',
        contractId: 'CDARDTMGSEXTYJDSKDEAA52DCYX3OZEP7SOLSF5CT3QSSAGBETWH7LO3',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'AMC',
        contractId: 'CAEBWGQGYLLN3KHAGEW6VNDS7FQL3MAIDPMAU6P3AHHI5YW5VGOE72LL',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'HIMS',
        contractId: 'CCCDVTRZNHCG52ZXSNTBLMZC2GQXMR3YZY7MZWQFQ3DAUF52LZD6N6SV',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'LLY',
        contractId: 'CAR37LJDK2PHTO2NJKKYGHQGP2SY5QIM4WADLDYWGH3THY2O3XU53KI5',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'COST',
        contractId: 'CBACMBV6OO6MB6S4NB4V7IPFKPOZCVL22GZG3QIRVUXDPT3B33PIQGUK',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'TTWO',
        contractId: 'CCUIUDZ7ZDBVSOBJG2HO2TNUDLOUBMKZB46NMFKIKITOOUDUKSSOOUI2',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'RBLX',
        contractId: 'CA7QG7YKEIZRO7CWBJOTZ3SSDSLPOZOGIJFFXHNYWFU5Q32ZHYISMUAS',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'IBM',
        contractId: 'CAD7GTZSDJOMR7N66CQT7TX6253WW6UC25MBV7GTZWD2A4EEQD2F64DM',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'MRNA',
        contractId: 'CB5DSRUATRWXLUTWBIYHBZ4NPUODQWBSM3K3LKSASXCVTPTINX5TGYR6',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'LULU',
        contractId: 'CAOURCGE6GBFMP2NCP7IU2NFS4TTQTUD47OV65I25QUNE5K4D3U7HQ6G',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SNAP',
        contractId: 'CBZJXY6XMLMEAT6CGIWX7XWOYUZULCCZ37CPHLHR3XBV2FNI3WFIEHAT',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'WYFI',
        contractId: 'CAGFLIVHJ3P7Z5LUC74SJY4FFILFO2C3NBHQUQYYDMMANAOV2BHLW6VQ',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'RIVN',
        contractId: 'CDVW2KKRGBHWAMYXD5KFRC65XCNQ6QMPF27TCJGK56EB4DVO4BANRC3H',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'NFLX',
        contractId: 'CB5REEJVITH4X6OKVK3DK7JOTTF66MNUGYTIVVWHVZ27LXF7YOWWGFMB',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'BULL',
        contractId: 'CBEHZ6M6YMFFZRSYOKBOXOP3Y4WKTOLTFIQ4HLJ7SCTXL6GCOT7XSCJP',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'QUBT',
        contractId: 'CAU6WBKWYDOEJMZLEJPKBSR7YG5FY7XIXNQH7FB6G4PJYBJHDZKERVOQ',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'NET',
        contractId: 'CANVGKHGU2E4ZHWUQMDG54DHO6GAOGUZB6QFF5WCQN46ZISQV7AAL3PN',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'SKHY',
        contractId: 'CBLDWO73ZGWFNWNHGN7JFNMOKIBUCPGSDNEJY2QS4LTDBJDUP52YA7IU',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'JNJ',
        contractId: 'CBQNN6DIY2VSS75U5563LUWQLTVFKKPW3RQFRMIGTLMCN4QAOHAENMGY',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'UPS',
        contractId: 'CCTOGJ6YDHLVGKEFFRIHH7CCLETLEEZV4YMQ3PL7SI23GEMGK5JK3SRB',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'DJT',
        contractId: 'CBTD75GNN5MQ5O4HGGNDNPYVCJYSGGPU66J25WAM3CQ7GNOK6ZDC2YJX',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'RDDT',
        contractId: 'CCL6EU763SIZW4LWKZHRMM5HF75GHLWNFLL7TVMFN42ZL35UYEEPGZJ6',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'GLD',
        contractId: 'CB7ZOXYL3NZMO4J3WRG6DVQDS5VYABSKLH4SF6FEYHVEXTNYAPXZI4DC',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
      {
        assetCode: 'EURC',
        contractId: 'CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV',
        assetIssuer: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
      },
      {
        assetCode: 'ANT',
        contractId: 'CCGK5VR4BROZDQPYXEPQPQ6B67PBI2XUKO4V34R7QILXXO3Z2YMOT5AC',
        assetIssuer: 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA',
      },
    ],
    supportedTokens: stellarSupportedTokens,
    nativeToken: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA' as const,
    bnUSD: 'CD6YBFFWMU2UJHX2NGRJ7RN76IJVTCC7MRA46DUBXNB7E6W7H7JRJ2CX',
    horizonRpcUrl: 'https://horizon.stellar.org',
    sorobanRpcUrl: 'https://rpc.ankr.com/stellar_soroban',
    chain: baseChainInfo[ChainKeys.STELLAR_MAINNET] satisfies BaseChainInfo<'STELLAR'>,
    pollingConfig: {
      pollingIntervalMs: 500,
      maxTimeoutMs: 30_000,
    },
    priorityFee: '10000',
    baseFee: '100',
  } as const satisfies StellarSpokeChainConfig,
  [ChainKeys.SUI_MAINNET]: {
    addresses: {
      connection:
        '0xf3b1e696a66d02cb776dc15aae73c68bc8f03adcb6ba0ec7f6332d9d90a6a3d2::connectionv3::0x3ee76d13909ac58ae13baab4c9be5a5142818d9a387aed641825e5d4356969bf',
      assetManagerConfigId: '0xcb7346339340b7f8dea40fcafb70721dc2fcfa7e8626a89fd954d46c1f928b61',
      assetManager:
        '0xa17a409164d1676db71b411ab50813ba2c7dd547d2df538c699049566f1ff922::asset_manager::0xcb7346339340b7f8dea40fcafb70721dc2fcfa7e8626a89fd954d46c1f928b61',
      xTokenManager: '',
      rateLimit: '',
    },
    supportedTokens: suiSupportedTokens,
    nativeToken: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' as const,
    bnUSD: '0xff4de2b2b57dd7611d2812d231a467d007b702a101fd5c7ad3b278257cddb507::bnusd::BNUSD',
    grpc_url: 'https://fullnode.mainnet.sui.io',
    chain: baseChainInfo[ChainKeys.SUI_MAINNET] satisfies BaseChainInfo<'SUI'>,
    pollingConfig: {
      pollingIntervalMs: 500,
      maxTimeoutMs: 15_000,
    },
  } as const satisfies SuiSpokeChainConfig,
  [ChainKeys.ICON_MAINNET]: {
    rpcUrl: 'https://ctz.solidwallet.io/api/v3',
    debugRpcUrl: 'https://ctz.solidwallet.io/api/v3d',
    addresses: {
      assetManager: 'cx1be33c283c7dc7617181d1b21a6a2309e71b1ee7',
      connection: 'cxe5cdf3b0f26967b0efc72d470d57bbf534268f94',
      rateLimit: 'cxbbdcea9e6757023a046067ba8daa3c4c50304358',
      wICX: 'cx3975b43d260fb8ec802cef6e60c2f4d07486f11d',
    },
    chain: baseChainInfo[ChainKeys.ICON_MAINNET] satisfies BaseChainInfo<'ICON'>,
    supportedTokens: iconSupportedTokens,
    nativeToken: 'cx0000000000000000000000000000000000000000' as const,
    bnUSD: 'cx88fd7df7ddff82f7cc735c871dc519838cb235bb',
    nid: '0x1',
    pollingConfig: {
      pollingIntervalMs: 2000,
      maxTimeoutMs: 90_000,
    },
  } as const satisfies IconSpokeChainConfig,
  [ChainKeys.NEAR_MAINNET]: {
    rpcUrl: 'https://free.rpc.fastnear.com',
    chain: baseChainInfo[ChainKeys.NEAR_MAINNET] as BaseChainInfo<'NEAR'>,
    nativeToken: 'NEAR',
    addresses: {
      assetManager: 'asset-manager.sodax.near',
      connection: 'connection.sodax.near',
      rateLimit: 'rate-limit.sodax.near',
      intentFiller: 'intent-filler.sodax.near',
    },
    supportedTokens: nearSupportedTokens,
    bnUSD: 'bnusd.sodax.near',
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 45_000,
    },
  } as const satisfies NearSpokeChainConfig,
  [ChainKeys.ETHEREUM_MAINNET]: {
    chain: baseChainInfo[ChainKeys.ETHEREUM_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://eth.merkle.io',
    addresses: {
      assetManager: '0x39E77f86C1B1f3fbAb362A82b49D2E86C09659B4',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x1f22279C89B213944b7Ea41daCB0a868DdCDFd13',
    supportedTokens: ethereumSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 12_000,
      maxTimeoutMs: 300_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.KAIA_MAINNET]: {
    chain: baseChainInfo[ChainKeys.KAIA_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://public-en.node.kaia.io',
    addresses: {
      assetManager: '0x6D2126DB97dd88AfA85127253807D04A066b6746',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0xF8D13cAcb8E2B6BA8396DbA35a7365EF6b603cd6',
    supportedTokens: kaiaSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,

  [ChainKeys.STACKS_MAINNET]: {
    addresses: {
      assetManager: 'SP3031RGK734636C8KGW2Y76TEQBTVX59Q472EQH0.asset-manager-state',
      connection: 'SP3031RGK734636C8KGW2Y76TEQBTVX59Q472EQH0.connection-v3',
      rateLimit: 'SP3031RGK734636C8KGW2Y76TEQBTVX59Q472EQH0.rate-limit-state',
      xTokenManager: '',
    },
    chain: baseChainInfo[ChainKeys.STACKS_MAINNET] satisfies BaseChainInfo<'STACKS'>,
    nativeToken: 'ST000000000000000000002AMW42H.nativetoken' as const,
    bnUSD: 'SP3031RGK734636C8KGW2Y76TEQBTVX59Q472EQH0.bnusd',
    supportedTokens: stacksSupportedTokens,
    rpcUrl: 'https://api.mainnet.hiro.so',
    pollingConfig: {
      pollingIntervalMs: 10_000,
      maxTimeoutMs: 120_000,
    },
  } as const satisfies StacksSpokeChainConfig,
  [ChainKeys.HEDERA_MAINNET]: {
    chain: baseChainInfo[ChainKeys.HEDERA_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://mainnet.hashio.io/api',
    mirrorNodeUrl: 'https://mainnet-public.mirrornode.hedera.com',
    addresses: {
      assetManager: '0x0df73542cC68bDC01b361d231c60F726B0e0bC05',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x0000000000000000000000000000000000a0286a',
    supportedTokens: hederaSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 2000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies HederaSpokeChainConfig,
  [ChainKeys.TRON_MAINNET]: {
    chain: baseChainInfo[ChainKeys.TRON_MAINNET] satisfies BaseChainInfo<'TRON'>,
    rpcUrl: 'https://api.trongrid.io',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      reserve: 'TKEsLgfqRdC9PX88hvW1WWnMhH53qCMe92',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: tronSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 3000,
      maxTimeoutMs: 90_000,
    },
  } as const satisfies TronSpokeChainConfig,
  [ChainKeys.ROBINHOOD_MAINNET]: {
    chain: baseChainInfo[ChainKeys.ROBINHOOD_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
    addresses: {
      assetManager: '0x0df73542cC68bDC01b361d231c60F726B0e0bC05',
      connection: '0x4555aC13D7338D9E671584C1D118c06B2a3C88eD',
    },
    nativeToken: '0x0000000000000000000000000000000000000000' as const,
    bnUSD: '0x3cd95C469be0EDFD12Bd4F3a4436B132B7908DF4',
    supportedTokens: robinhoodSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 1000,
      maxTimeoutMs: 60_000,
    },
  } as const satisfies EvmSpokeChainConfig,
  [ChainKeys.XRP_MAINNET]: {
    chain: baseChainInfo[ChainKeys.XRP_MAINNET] satisfies BaseChainInfo<'XRP'>,
    rpcUrl: 'https://xrplcluster.com',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      reserve: 'rbtWzBnJB84fKuVCg2qbKKX4EUtCWVik7',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: xrpSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 3000,
      // XRPL validates in ~4s and the relay attests at 0 confirmations, but the hub mint still
      // has to land, so this matches Tron's budget rather than XRPL's ledger close time.
      maxTimeoutMs: 90_000,
    },
  } as const satisfies XrpSpokeChainConfig,
  [ChainKeys.MONAD_MAINNET]: {
    chain: baseChainInfo[ChainKeys.MONAD_MAINNET] satisfies BaseChainInfo<'EVM'>,
    rpcUrl: 'https://rpc.monad.xyz',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      reserve: '0xCa487AF198d7605CE0435151711a5a93e1Dbb149',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: monadSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 2000,
      maxTimeoutMs: 90_000,
    },
  } as const satisfies MonadSpokeChainConfig,
  [ChainKeys.TON_MAINNET]: {
    chain: baseChainInfo[ChainKeys.TON_MAINNET] satisfies BaseChainInfo<'TON'>,
    rpcUrl: 'https://toncenter.com/api/v2/jsonRPC',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      reserve: '0:2a7f65800a2ebe06fa227e7f29cd188d5c3e39d0566d8646c8c73104417a6a97',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: tonSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 5000,
      maxTimeoutMs: 120_000,
    },
  } as const satisfies TonSpokeChainConfig,
  [ChainKeys.ZCASH_MAINNET]: {
    chain: baseChainInfo[ChainKeys.ZCASH_MAINNET] satisfies BaseChainInfo<'ZCASH'>,
    // No public Zcash RPC indexes addresses; set an address-indexed endpoint through config.
    rpcUrl: '',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      reserve: 't1TFab5a31gE6bxzatfs1KSqiportHDCE3X',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: zcashSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 15_000,
      // Zcash targets 75-second blocks and the relay waits for a confirmation.
      maxTimeoutMs: 600_000,
    },
  } as const satisfies ZcashSpokeChainConfig,
  [ChainKeys.CARDANO_MAINNET]: {
    chain: baseChainInfo[ChainKeys.CARDANO_MAINNET] satisfies BaseChainInfo<'CARDANO'>,
    // Koios: the public mainnet endpoint is keyless and rate limited; point this at a keyed one for production traffic.
    rpcUrl: 'https://api.koios.rest/api/v1',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      // Derived on-chain by the bridge contract at `bridge:reserve:1815`; the relay returns the current one per deposit.
      reserve: 'addr1vx0h73rxdjtggq58vadnyfp7dnduu3l90750lmlurmr20kgej3dfa',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: cardanoSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 15_000,
      // The relay waits for 15 confirmations (about 5 minutes) before attesting.
      maxTimeoutMs: 900_000,
    },
  } as const satisfies CardanoSpokeChainConfig,
  [ChainKeys.BITCOIN_MPC_MAINNET]: {
    chain: baseChainInfo[ChainKeys.BITCOIN_MPC_MAINNET] satisfies BaseChainInfo<'BITCOIN_MPC'>,
    // Esplora: this public endpoint is rate limited per IP; point this at your own for production traffic.
    rpcUrl: 'https://blockstream.info/api',
    // MPC-relay REST endpoint (notify + deposit-address). Not the intent relay.
    mpcRelayApiEndpoint: 'https://e3e55uxnxd.execute-api.us-east-2.amazonaws.com',
    addresses: {
      // P2WPKH of the bridge contract's derived key; the relay returns the current one per deposit.
      reserve: 'bc1qmml7kkhmkaxazntnpevs4tjr9jw4r35z2ltcdy',
    },
    nativeToken: '0x0000000000000000000000000000000000000000',
    bnUSD: '',
    supportedTokens: bitcoinMpcSupportedTokens,
    pollingConfig: {
      pollingIntervalMs: 30_000,
      // The relay waits for one confirmation; a Bitcoin block can take well over 10 minutes.
      maxTimeoutMs: 3_600_000,
    },
  } as const satisfies BitcoinMpcSpokeChainConfig,
} as const satisfies Record<SpokeChainKey, SpokeChainConfig>;

export const supportedSpokeChains: SpokeChainKey[] = Object.keys(spokeChainConfig) as SpokeChainKey[];

export type GetChainType<C extends SpokeChainKey | ChainType | undefined> = C extends undefined
  ? undefined
  : C extends ChainType
    ? C
    : C extends SpokeChainKey
      ? (typeof spokeChainConfig)[C]['chain']['type']
      : ChainType;

export const bnUSDLegacySpokeChainIds = [
  ChainKeys.ICON_MAINNET,
  ChainKeys.SUI_MAINNET,
  ChainKeys.STELLAR_MAINNET,
] as const;
export const newbnUSDSpokeChainIds = CHAIN_KEYS.filter(chainId => chainId !== ChainKeys.ICON_MAINNET);
export type LegacybnUSDChainId = (typeof bnUSDLegacySpokeChainIds)[number];

export const bnUSDLegacyTokens = [
  spokeChainConfig[ChainKeys.ICON_MAINNET].supportedTokens.bnUSD,
  spokeChainConfig[ChainKeys.SUI_MAINNET].supportedTokens.legacybnUSD,
  spokeChainConfig[ChainKeys.STELLAR_MAINNET].supportedTokens.legacybnUSD,
] as const;

export type LegacybnUSDTokenAddress = (typeof bnUSDLegacyTokens)[number]['address'];
export type LegacybnUSDToken = (typeof bnUSDLegacyTokens)[number];
export type NewbnUSDChainId = (typeof newbnUSDSpokeChainIds)[number];

export const hubConfig = {
  chain: baseChainInfo[ChainKeys.SONIC_MAINNET] satisfies BaseChainInfo<'EVM'>,
  addresses: {
    assetManager: '0x60c5681bD1DB4e50735c4cA3386005A4BA4937C0',
    hubWallet: '0xA0ed3047D358648F2C0583B415CffCA571FDB544',
    xTokenManager: '0x5bD2843de9D6b0e6A05d0FB742072274EA3C6CA3',
    icxMigration: '0x8294DE9fc60F5ABCc19245E5857071d7C42B9875',
    balnSwap: '0x610a90B61b89a98b954d5750E94834Aa45d08d10',
    sodaToken: '0x7c7d53eecda37a87ce0d5bf8e0b24512a48dc963',
    sodaVault: '0x21685E341DE7844135329914Be6Bd8D16982d834',
    stakedSoda: '0x4333B324102d00392038ca92537DfbB8CB0DAc68',
    xSoda: '0xADC6561Cc8FC31767B4917CCc97F510D411378d9',
    stakingRouter: '0xE287Cd568543d880e0F0DfaDCE18B44930759367',
    walletRouter: '0xC67C3e55c665E78b25dc9829B3Aa5af47d914733',
  },
  nativeToken: '0x0000000000000000000000000000000000000000',
  wrappedNativeToken: '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
  supportedTokens: sonicSupportedTokens,
  bnUSD: sonicSupportedTokens.bnUSD.address,
  pollingConfig: {
    pollingIntervalMs: 500,
    maxTimeoutMs: 30_000,
  },
  rpcUrl: 'https://rpc.soniclabs.com',
} as const satisfies HubConfig;

export type IntentRelayChainId = (typeof RelayChainIdMap)[keyof typeof RelayChainIdMap];
export type IntentRelayChainIdMap = Record<ChainKey, IntentRelayChainId>;
