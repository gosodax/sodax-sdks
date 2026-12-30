import { describe, it, expect } from 'vitest';
import { ChainKeys, type Address, type ChainKey, type XToken } from '@sodax/types';
import { estimateSwapSpeedTier } from './speed-tier.js';

const SODA_VAULT = '0x1111111111111111111111111111111111111111' as Address;
const PLAIN_VAULT = '0x2222222222222222222222222222222222222222' as Address;
// Mirrors real config, where a spoke token's hubAsset differs from its vault and is never itself a
// reserve — so an estimator reading hubAsset instead of vault can never reach the fast branch.
const HUB_ASSET = '0x3333333333333333333333333333333333333333' as Address;

// Minimal XToken fixture — only the fields the speed-tier logic reads (chainKey, vault).
const token = (chainKey: ChainKey, vault: Address): XToken => ({
  symbol: 'TKN',
  name: 'Token',
  decimals: 18,
  address: '0x0000000000000000000000000000000000000000',
  chainKey,
  hubAsset: HUB_ASSET,
  vault,
});

// Predicate stand-in for config.isMoneyMarketReserveAsset, which is backed by the reserve set.
const isSodaAsset = (vault: Address): boolean => vault.toLowerCase() === SODA_VAULT.toLowerCase();

describe('estimateSwapSpeedTier', () => {
  // Exact values, not arithmetic on the constants: changing a constant must fail here.
  it.each([
    { src: ChainKeys.BSC_MAINNET, sodaAsset: true, estimatedSeconds: 20, tier: 'fast' },
    { src: ChainKeys.BSC_MAINNET, sodaAsset: false, estimatedSeconds: 40, tier: 'slow' },
    { src: ChainKeys.ETHEREUM_MAINNET, sodaAsset: true, estimatedSeconds: 55, tier: 'slow' },
    { src: ChainKeys.ETHEREUM_MAINNET, sodaAsset: false, estimatedSeconds: 75, tier: 'slow' },
    { src: ChainKeys.XRP_MAINNET, sodaAsset: true, estimatedSeconds: 35, tier: 'slow' },
    { src: ChainKeys.XRP_MAINNET, sodaAsset: false, estimatedSeconds: 55, tier: 'slow' },
    { src: ChainKeys.SONIC_MAINNET, sodaAsset: true, estimatedSeconds: 10, tier: 'fast' },
    { src: ChainKeys.SONIC_MAINNET, sodaAsset: false, estimatedSeconds: 30, tier: 'normal' },
    { src: ChainKeys.BITCOIN_MPC_MAINNET, sodaAsset: true, estimatedSeconds: 620, tier: 'slow' },
    { src: ChainKeys.BITCOIN_MPC_MAINNET, sodaAsset: false, estimatedSeconds: 640, tier: 'slow' },
    { src: ChainKeys.BITCOIN_MAINNET, sodaAsset: true, estimatedSeconds: 20, tier: 'fast' },
  ])('from $src, sodaAsset=$sodaAsset → $estimatedSeconds s / $tier', row => {
    const vault = row.sodaAsset ? SODA_VAULT : PLAIN_VAULT;

    expect(
      estimateSwapSpeedTier(
        { srcToken: token(row.src, vault), dstToken: token(ChainKeys.ARBITRUM_MAINNET, vault) },
        isSodaAsset,
      ),
    ).toEqual({ tier: row.tier, estimatedSeconds: row.estimatedSeconds });
  });

  it.each([
    { src: ChainKeys.BSC_MAINNET, toSodaAsset: 20, toPlain: 40 },
    { src: ChainKeys.ETHEREUM_MAINNET, toSodaAsset: 55, toPlain: 75 },
    { src: ChainKeys.XRP_MAINNET, toSodaAsset: 35, toPlain: 55 },
    { src: ChainKeys.SONIC_MAINNET, toSodaAsset: 10, toPlain: 30 },
  ])('picks the base from the received token only, from $src', ({ src, toSodaAsset, toPlain }) => {
    const plain = token(ChainKeys.BSC_MAINNET, PLAIN_VAULT);
    const soda = token(ChainKeys.BSC_MAINNET, SODA_VAULT);

    expect(
      estimateSwapSpeedTier({ srcToken: token(src, PLAIN_VAULT), dstToken: soda }, isSodaAsset).estimatedSeconds,
    ).toBe(toSodaAsset);
    expect(
      estimateSwapSpeedTier({ srcToken: token(src, SODA_VAULT), dstToken: plain }, isSodaAsset).estimatedSeconds,
    ).toBe(toPlain);
  });

  it.each([
    ChainKeys.ETHEREUM_MAINNET,
    ChainKeys.XRP_MAINNET,
    ChainKeys.SONIC_MAINNET,
    ChainKeys.BITCOIN_MPC_MAINNET,
  ])('ignores the destination chain: to %s equals the plain base', dst => {
    const srcToken = token(ChainKeys.BSC_MAINNET, PLAIN_VAULT);

    expect(estimateSwapSpeedTier({ srcToken, dstToken: token(dst, PLAIN_VAULT) }, isSodaAsset)).toEqual({
      tier: 'slow',
      estimatedSeconds: 40,
    });
    expect(estimateSwapSpeedTier({ srcToken, dstToken: token(dst, SODA_VAULT) }, isSodaAsset)).toEqual({
      tier: 'fast',
      estimatedSeconds: 20,
    });
  });

  it('applies the source adjustment once when both sides are on Ethereum', () => {
    const eth = token(ChainKeys.ETHEREUM_MAINNET, SODA_VAULT);

    expect(estimateSwapSpeedTier({ srcToken: eth, dstToken: eth }, isSodaAsset).estimatedSeconds).toBe(55);
  });
});
