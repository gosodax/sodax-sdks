import { ChainKeys, type EvmChainKey } from '@sodax/types';
import type { Address } from 'viem';

/** wagmi connector id of the Privy email wallet — also its `xConnectorId`. */
export const PRIVY_CONNECTOR_ID = 'privy';
export const PRIVY_CONNECTOR_NAME = 'Email (Privy)';
/** Oldest `@privy-io/react-auth` this integration is tested against; `privy()` skips older ones. */
export const MIN_PRIVY_VERSION = '3.40.0';

// Only non-interactive work is timed. A login modal on screen and pass-through signing requests never are:
// a user may be typing a one-time or MFA code.
/** The whole page-load restore; wagmi reconnects wallets in sequence, so others wait on this. */
export const RECONNECT_BUDGET_MS = 3_000;
/** Privy `ready` before opening the login modal. */
export const READY_CONNECT_MS = 15_000;
/** Privy's login modal appearing after `login()`, which returns without one while Privy still holds a user. */
export const LOGIN_OPEN_MS = 5_000;
/** The embedded wallet appearing after login or creation, and a `createWallet()` call. */
export const WALLET_MS = 30_000;
/** Each connector-internal call into Privy (provider, chain id, chain switch, logout). */
export const INTERNAL_CALL_MS = 10_000;
/** The chain head read before a sponsored send; nothing is sent when it fails or times out. */
export const SPONSORED_HEAD_READ_MS = 10_000;

/**
 * The chains where `privy({ sponsorGas })` can pay gas for the Privy wallet: Privy's "App pays" chains that
 * SODAX settles through the intent relay, as of 2026-12-18. `sponsorGas: true` covers exactly these chains.
 * Enable each one you sponsor in the Privy dashboard.
 */
export const PRIVY_SPONSORABLE_CHAIN_KEYS: readonly EvmChainKey[] = Object.freeze([
  ChainKeys.ARBITRUM_MAINNET,
  ChainKeys.BASE_MAINNET,
  ChainKeys.OPTIMISM_MAINNET,
  ChainKeys.BSC_MAINNET,
  ChainKeys.POLYGON_MAINNET,
  ChainKeys.ETHEREUM_MAINNET,
  ChainKeys.ROBINHOOD_MAINNET,
]);

export const ENTRY_POINT_06: Address = '0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789';
export const ENTRY_POINT_07: Address = '0x0000000071727de22e5e9d8baf0edac6f37da032';
const ENTRY_POINT_08: Address = '0x4337084d9e255ff0702461cf8895ce9e3b5ff108';
export const ENTRY_POINTS: readonly Address[] = [ENTRY_POINT_06, ENTRY_POINT_07, ENTRY_POINT_08];
