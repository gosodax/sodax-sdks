import { ChainKeys, type Address, type ChainKey, type XToken } from '@sodax/types';

/** Adding a label is a breaking change for consumers that switch over the set. */
export type SwapSpeedTier = 'fast' | 'normal' | 'slow';

/** `estimatedSeconds` is the source of truth; `tier` is derived from it. */
export type SwapSpeedTierResult = {
  tier: SwapSpeedTier;
  estimatedSeconds: number;
};

export type SwapSpeedTierParams = {
  srcToken: XToken;
  dstToken: XToken;
};

/**
 * Base estimates in seconds, not measured at runtime: the median from handing the source transaction hash
 * to SODAX until the solver fill. Sending the source transaction and the destination payout come on top.
 */
export const SPEED_TIER_SECONDS = {
  /** The received token is a sodaAsset. */
  sodaAsset: 20,
  default: 40,
  /** @deprecated No longer applied. Use {@link SPEED_TIER_SOURCE_ADJUSTMENT_SECONDS}. */
  ethereumPenalty: 10,
} as const;

/** Seconds added to the base for the source chain; a chain not listed adds nothing. */
export const SPEED_TIER_SOURCE_ADJUSTMENT_SECONDS: Readonly<Partial<Record<ChainKey, number>>> = {
  [ChainKeys.ETHEREUM_MAINNET]: 35,
  [ChainKeys.XRP_MAINNET]: 15,
  // Not measured yet: a typical wait for the one Bitcoin block the relay needs.
  [ChainKeys.BITCOIN_MPC_MAINNET]: 600,
  // Sonic is the hub, so there is no relay step to wait for.
  [ChainKeys.SONIC_MAINNET]: -10,
};

/** Inclusive upper bounds. */
export const SPEED_TIER_THRESHOLDS = {
  fast: 20,
  normal: 30,
} as const;

const secondsToTier = (seconds: number): SwapSpeedTier => {
  if (seconds <= SPEED_TIER_THRESHOLDS.fast) return 'fast';
  if (seconds <= SPEED_TIER_THRESHOLDS.normal) return 'normal';
  return 'slow';
};

/**
 * Offline estimate. `isSodaAssetRelated` is queried with `XToken.vault`, not `hubAsset`: the reserve set
 * is built from vault addresses, so a hub asset only matches where `hubAsset === vault`.
 */
export function estimateSwapSpeedTier(
  { srcToken, dstToken }: SwapSpeedTierParams,
  isSodaAssetRelated: (vault: Address) => boolean,
): SwapSpeedTierResult {
  // Only the received token sets the base: selling a sodaAsset does not make the swap faster.
  const baseSeconds = isSodaAssetRelated(dstToken.vault) ? SPEED_TIER_SECONDS.sodaAsset : SPEED_TIER_SECONDS.default;
  const estimatedSeconds = baseSeconds + (SPEED_TIER_SOURCE_ADJUSTMENT_SECONDS[srcToken.chainKey] ?? 0);

  return { tier: secondsToTier(estimatedSeconds), estimatedSeconds };
}
