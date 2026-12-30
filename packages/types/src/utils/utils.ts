import {
  newbnUSDSpokeChainIds,
  type SpokeChainKey,
  type LegacybnUSDChainId,
  type NewbnUSDChainId,
  bnUSDLegacySpokeChainIds,
  bnUSDLegacyTokens,
  spokeChainConfig,
  type LegacybnUSDToken,
  HUB_CHAIN_KEY,
  EVM_CHAIN_KEYS,
  EVM_CHAIN_KEYS_SET,
  type EvmChainKey,
  BITCOIN_CHAIN_KEYS_SET,
  type BITCOIN_CHAIN_KEYS,
  SONIC_CHAIN_KEYS_SET,
  type SONIC_CHAIN_KEYS,
  SOLANA_CHAIN_KEYS_SET,
  type SOLANA_CHAIN_KEYS,
  NEAR_CHAIN_KEYS_SET,
  type NEAR_CHAIN_KEYS,
  STELLAR_CHAIN_KEYS_SET,
  type STELLAR_CHAIN_KEYS,
  ICON_CHAIN_KEYS_SET,
  type ICON_CHAIN_KEYS,
  SUI_CHAIN_KEYS_SET,
  type SUI_CHAIN_KEYS,
  INJECTIVE_CHAIN_KEYS_SET,
  type INJECTIVE_CHAIN_KEYS,
  STACKS_CHAIN_KEYS_SET,
  type STACKS_CHAIN_KEYS,
  TRON_CHAIN_KEYS_SET,
  type TRON_CHAIN_KEYS,
  XRP_CHAIN_KEYS_SET,
  type XRP_CHAIN_KEYS,
  TON_CHAIN_KEYS_SET,
  type TON_CHAIN_KEYS,
  ZCASH_CHAIN_KEYS_SET,
  type ZCASH_CHAIN_KEYS,
  CARDANO_CHAIN_KEYS_SET,
  type CARDANO_CHAIN_KEYS,
  BITCOIN_MPC_CHAIN_KEYS_SET,
  type BITCOIN_MPC_CHAIN_KEYS,
  MpcRelayChainMap,
  MpcRelayPayoutMinimums,
  MpcRelayPayoutFloors,
  type MpcRelayChainInfo,
  type MpcRelayChainKey,
  baseChainInfo,
  RelayChainIdMap,
  type IntentRelayChainId,
  IntentRelayChainIdToChainKey,
  EVM_SPOKE_ONLY_CHAIN_KEYS_SET,
  type EVM_SPOKE_ONLY_CHAIN_KEYS,
  type GetChainType,
} from '../chains/chains.js';
import { ChainKeys, spokeChainKeysSet, type ChainKey } from '../chains/chain-keys.js';
import type { XToken } from '../chains/tokens.js';
import { type ConcentratedLiquidityConfig, concentratedLiquidityConfig } from '../dex/dex.js';
import { type SolverConfig, solverConfig } from '../common/constants.js';
import type { IWalletProvider } from '../wallet/providers.js';

export function isHubChainKey(chainId: SpokeChainKey): boolean {
  return chainId === HUB_CHAIN_KEY;
}

export function isSpokeChainKey(chainId: SpokeChainKey): boolean {
  return spokeChainKeysSet.has(chainId);
}

// NOTE: this function includes sonic (hub chain)
export function isEvmChainKey(chainId: SpokeChainKey): boolean {
  return EVM_CHAIN_KEYS_SET.has(chainId as (typeof EVM_CHAIN_KEYS)[number]);
}

export function isEvmSpokeOnlyChainKey(chainId: SpokeChainKey): boolean {
  return EVM_SPOKE_ONLY_CHAIN_KEYS_SET.has(chainId as (typeof EVM_SPOKE_ONLY_CHAIN_KEYS)[number]);
}

export function isBitcoinChainKey(chainId: SpokeChainKey): boolean {
  return BITCOIN_CHAIN_KEYS_SET.has(chainId as (typeof BITCOIN_CHAIN_KEYS)[number]);
}

export function isSonicChainKey(chainId: SpokeChainKey): boolean {
  return SONIC_CHAIN_KEYS_SET.has(chainId as (typeof SONIC_CHAIN_KEYS)[number]);
}

export function isSolanaChainKey(chainId: SpokeChainKey): boolean {
  return SOLANA_CHAIN_KEYS_SET.has(chainId as (typeof SOLANA_CHAIN_KEYS)[number]);
}

export function isNearChainKey(chainId: SpokeChainKey): boolean {
  return NEAR_CHAIN_KEYS_SET.has(chainId as (typeof NEAR_CHAIN_KEYS)[number]);
}

export function isStellarChainKey(chainId: SpokeChainKey): boolean {
  return STELLAR_CHAIN_KEYS_SET.has(chainId as (typeof STELLAR_CHAIN_KEYS)[number]);
}

export function isIconChainKey(chainId: SpokeChainKey): boolean {
  return ICON_CHAIN_KEYS_SET.has(chainId as (typeof ICON_CHAIN_KEYS)[number]);
}

export function isSuiChainKey(chainId: SpokeChainKey): boolean {
  return SUI_CHAIN_KEYS_SET.has(chainId as (typeof SUI_CHAIN_KEYS)[number]);
}

export function isInjectiveChainKey(chainId: SpokeChainKey): boolean {
  return INJECTIVE_CHAIN_KEYS_SET.has(chainId as (typeof INJECTIVE_CHAIN_KEYS)[number]);
}

export function isStacksChainKey(chainId: SpokeChainKey): boolean {
  return STACKS_CHAIN_KEYS_SET.has(chainId as (typeof STACKS_CHAIN_KEYS)[number]);
}

export function isTronChainKey(chainId: SpokeChainKey): boolean {
  return TRON_CHAIN_KEYS_SET.has(chainId as (typeof TRON_CHAIN_KEYS)[number]);
}

export function isXrpChainKey(chainId: SpokeChainKey): boolean {
  return XRP_CHAIN_KEYS_SET.has(chainId as (typeof XRP_CHAIN_KEYS)[number]);
}

export function isTonChainKey(chainId: SpokeChainKey): boolean {
  return TON_CHAIN_KEYS_SET.has(chainId as (typeof TON_CHAIN_KEYS)[number]);
}

export function isZcashChainKey(chainId: SpokeChainKey): boolean {
  return ZCASH_CHAIN_KEYS_SET.has(chainId as (typeof ZCASH_CHAIN_KEYS)[number]);
}

export function isCardanoChainKey(chainId: SpokeChainKey): boolean {
  return CARDANO_CHAIN_KEYS_SET.has(chainId as (typeof CARDANO_CHAIN_KEYS)[number]);
}

/** Bitcoin over the MPC relay; RadFi Bitcoin ({@link isBitcoinChainKey}) is a separate chain and does not match. */
export function isBitcoinMpcChainKey(chainId: SpokeChainKey): boolean {
  return BITCOIN_MPC_CHAIN_KEYS_SET.has(chainId as (typeof BITCOIN_MPC_CHAIN_KEYS)[number]);
}

export function isMonadChainKey(chainId: SpokeChainKey): boolean {
  return chainId === ChainKeys.MONAD_MAINNET;
}

export function getChainType<K extends SpokeChainKey>(chainId: K): GetChainType<K> {
  const type = baseChainInfo[chainId].type;
  if (!type) {
    throw new Error(
      `[getChainType] Unsupported chain id: ${chainId}. Valid chain ids: ${Object.keys(baseChainInfo).join(', ')}`,
    );
  }
  return type as GetChainType<K>;
}

export const EVM_CHAIN_ID_TO_KEY: ReadonlyMap<number, EvmChainKey> = new Map(
  EVM_CHAIN_KEYS.map(key => {
    const id = baseChainInfo[key].chainId;
    if (typeof id !== 'number') {
      throw new Error(`[@sodax/types] EVM chain ${key} has non-numeric chainId`);
    }
    return [id, key];
  }),
);

export function getEvmChainKeyByChainId(chainId: number | undefined): EvmChainKey | undefined {
  return chainId === undefined ? undefined : EVM_CHAIN_ID_TO_KEY.get(chainId);
}

export function isLegacybnUSDChainId(chainId: SpokeChainKey): boolean {
  return bnUSDLegacySpokeChainIds.includes(chainId as LegacybnUSDChainId);
}

export function isNewbnUSDChainId(chainId: SpokeChainKey): boolean {
  return newbnUSDSpokeChainIds.includes(chainId as NewbnUSDChainId);
}

export function isLegacybnUSDToken(token: XToken | string): boolean {
  if (typeof token === 'string') {
    return bnUSDLegacyTokens.some(t => t.address.toLowerCase() === token.toLowerCase());
  }
  return bnUSDLegacyTokens.some(t => t.address.toLowerCase() === token.address.toLowerCase());
}

export function getbnUSDToken(chainId: SpokeChainKey): XToken | undefined {
  if ('bnUSD' in spokeChainConfig[chainId].supportedTokens) {
    return spokeChainConfig[chainId].supportedTokens.bnUSD;
  }

  return undefined;
}

export function isNewbnUSDToken(token: XToken | string): boolean {
  if (typeof token === 'string') {
    return newbnUSDSpokeChainIds
      .map(chainId => getbnUSDToken(chainId))
      .some(t => t?.address.toLowerCase() === token.toLowerCase());
  }
  return newbnUSDSpokeChainIds
    .map(chainId => getbnUSDToken(chainId))
    .some(t => t?.address.toLowerCase() === token.address.toLowerCase());
}

export function getAllLegacybnUSDTokens(): { token: LegacybnUSDToken; chainId: LegacybnUSDChainId }[] {
  return bnUSDLegacySpokeChainIds.map(chainId => ({
    token: spokeChainConfig[chainId].supportedTokens.legacybnUSD,
    chainId,
  }));
}

export function getConcentratedLiquidityConfig(): ConcentratedLiquidityConfig {
  return concentratedLiquidityConfig;
}

export function getSolverConfig(): SolverConfig {
  return solverConfig;
}

export function isNativeToken(chainId: SpokeChainKey, token: XToken | string): boolean {
  if (typeof token === 'string') {
    return token.toLowerCase() === spokeChainConfig[chainId].nativeToken.toLowerCase();
  }

  return token.address.toLowerCase() === spokeChainConfig[chainId].nativeToken.toLowerCase();
}

export function getIntentRelayChainId(chainKey: SpokeChainKey): IntentRelayChainId {
  return RelayChainIdMap[chainKey];
}

/** True when the chain settles through the MPC relay rather than the intent relay ({@link MpcRelayChainMap} is the definition). */
export function isMpcRelayChainKey(chainId: SpokeChainKey): boolean {
  return chainId in MpcRelayChainMap;
}

/** Look up the floor by token identity, independently of its display symbol. */
export function getMpcPayoutMinimum(token: Pick<XToken, 'chainKey' | 'address'>): bigint | undefined {
  const floors = MpcRelayPayoutMinimums[token.chainKey];
  if (!floors) return undefined;
  const address = isEvmChainKey(token.chainKey)
    ? Object.keys(floors).find(key => key.toLowerCase() === token.address.toLowerCase())
    : token.address;
  return address !== undefined && Object.hasOwn(floors, address) ? floors[address] : undefined;
}

/**
 * The stricter of a token's {@link MpcRelayPayoutMinimums} and {@link MpcRelayPayoutFloors} entries, when a payout fails
 * to meet it; `minimum` is in `decimals`. `inclusive` is true for a floor the amount may equal, false for a minimum it
 * must exceed.
 */
export type MpcPayoutMinimum = { symbol: string; decimals: number; minimum: bigint; inclusive: boolean };

/**
 * Unmet MPC payout minimum, or `undefined`; equal to a minimum fails (relay skips once fee >= amount), equal to a floor passes.
 * `amount` (in `amountDecimals`, default the payout token's) is truncated to the token's decimals first, as delivery would.
 */
export function getUnmetMpcPayoutMinimum({
  token,
  amount,
  amountDecimals = token.decimals,
}: {
  token: Pick<XToken, 'chainKey' | 'address' | 'symbol' | 'decimals'>;
  amount: bigint;
  amountDecimals?: number;
}): MpcPayoutMinimum | undefined {
  const fee = getMpcPayoutMinimum(token);
  const floor = MpcRelayPayoutFloors[token.chainKey]?.[token.address];
  const inclusive = floor !== undefined && (fee === undefined || floor > fee);
  const minimum = inclusive ? floor : fee;
  if (minimum === undefined) return undefined;
  const delivered =
    amountDecimals >= token.decimals
      ? amount / 10n ** BigInt(amountDecimals - token.decimals)
      : amount * 10n ** BigInt(token.decimals - amountDecimals);
  if (inclusive ? delivered >= minimum : delivered > minimum) return undefined;
  return { symbol: token.symbol, decimals: token.decimals, minimum, inclusive };
}

/** Throws for an intent-relay chain, which is a routing bug rather than a runtime condition (guard with {@link isMpcRelayChainKey}). */
export function getMpcRelayChainInfo(chainKey: SpokeChainKey): MpcRelayChainInfo {
  const info = MpcRelayChainMap[chainKey as MpcRelayChainKey];
  if (!info) {
    throw new Error(`Chain ${chainKey} does not settle through the MPC relay`);
  }
  return info;
}

export function getChainKeyFromRelayChainId(chainId: IntentRelayChainId): ChainKey {
  const chainKey = IntentRelayChainIdToChainKey.get(chainId);
  if (!chainKey) {
    throw new Error(`Invalid intent relay chain id: ${chainId}`);
  }
  return chainKey;
}

export function isValidWalletProviderForChainKey(chainKey: SpokeChainKey, walletProvider: IWalletProvider): boolean {
  const chainType = getChainType(chainKey);
  // MPC Bitcoin signs with the Bitcoin wallet provider.
  return (chainType === 'BITCOIN_MPC' ? 'BITCOIN' : chainType) === walletProvider.chainType;
}
