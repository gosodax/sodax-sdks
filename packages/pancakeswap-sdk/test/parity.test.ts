import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import { Fraction } from '../src/core/fraction.js';
import type { NumberFormat } from '../src/core/format.js';
import { Token } from '../src/core/token.js';
import {
  decodePoolKey,
  encodeCLPositionManagerDecreaseLiquidityCalldata,
  encodeCLPositionManagerIncreaseLiquidityCalldata,
  encodeCLPositionManagerMintCalldata,
  getPoolId,
  maxLiquidityForAmount0Precise,
  maxLiquidityForAmount1,
  maxLiquidityForAmounts,
  PositionMath,
  type Price,
  sqrtRatioX96ToPrice,
  TickMath,
  tickToPrice,
} from '../src/index.js';
import type { EncodedPoolKey, PoolKey } from '../src/infinity/types.js';
import fixtures from './fixtures/upstream.json' with { type: 'json' };

// Must match `formats` in scripts/capture-fixtures.mjs.
const formats: (NumberFormat | undefined)[] = [
  undefined,
  { decimalSeparator: ',' },
  { groupSeparator: ' ', groupSize: 3, secondaryGroupSize: 2, fractionGroupSeparator: ' ', fractionGroupSize: 2 },
];

const tokens = fixtures.tokens.map(
  ([address, decimals, symbol, name]) =>
    new Token(146, address as Address, decimals as number, symbol as string, (name ?? undefined) as string | undefined),
);

const priceOut = (p: Price<Token, Token>) => ({
  numerator: p.numerator.toString(),
  denominator: p.denominator.toString(),
  baseCurrency: p.baseCurrency.address,
  quoteCurrency: p.quoteCurrency.address,
  significant: p.toSignificant(6),
  fixed: p.toFixed(),
  invertedSignificant: p.invert().toSignificant(8),
});

type ArgsFixture = (typeof fixtures.pools)[number]['args'];
const args = (raw: ArgsFixture) => ({
  tokenId: BigInt(raw.tokenId),
  tickLower: raw.tickLower,
  tickUpper: raw.tickUpper,
  liquidity: BigInt(raw.liquidity),
  amount0Max: BigInt(raw.amount0Max),
  amount1Max: BigInt(raw.amount1Max),
  deadline: BigInt(raw.deadline),
  hookData: raw.hookData as Hex,
  decreaseLiquidity: BigInt(raw.decreaseLiquidity),
});

describe(`parity with ${Object.entries(fixtures.upstream)
  .map(([name, version]) => `${name}@${version}`)
  .join(', ')}`, () => {
  it('formats fractions the same', () => {
    for (const { numerator, denominator, significant, fixed } of fixtures.fractions) {
      const fraction = new Fraction(numerator, denominator);
      for (const [digits, rounding, formatIndex, expected] of significant) {
        expect(fraction.toSignificant(digits as number, formats[formatIndex as number], rounding as number)).toBe(
          expected,
        );
      }
      for (const [places, rounding, formatIndex, expected] of fixed) {
        expect(fraction.toFixed(places as number, formats[formatIndex as number], rounding as number)).toBe(expected);
      }
    }
  });

  it('computes the same tick math', () => {
    for (const { tick, sqrtRatioX96 } of fixtures.tickMath) {
      expect(TickMath.getSqrtRatioAtTick(tick).toString()).toBe(sqrtRatioX96);
    }
    for (const { sqrtRatioX96, tick } of fixtures.tickAtSqrtRatio) {
      expect(TickMath.getTickAtSqrtRatio(BigInt(sqrtRatioX96))).toBe(tick);
    }
  });

  it('computes the same liquidity', () => {
    for (const f of fixtures.liquidity) {
      const [a, b, current] = [f.sqrtRatioAX96, f.sqrtRatioBX96, f.sqrtRatioCurrentX96].map(BigInt) as [
        bigint,
        bigint,
        bigint,
      ];
      expect(maxLiquidityForAmount0Precise(a, b, f.amount0).toString()).toBe(f.amount0Precise);
      expect(maxLiquidityForAmount1(a, b, f.amount1).toString()).toBe(f.amount1Only);
      expect(maxLiquidityForAmounts(current, a, b, f.amount0, f.amount1, true).toString()).toBe(f.precise);
      expect(maxLiquidityForAmounts(current, a, b, f.amount0, f.amount1, false).toString()).toBe(f.imprecise);
    }
  });

  it('computes the same position amounts', () => {
    for (const f of fixtures.positions) {
      const sqrt = BigInt(f.sqrtRatioX96);
      const liquidity = BigInt(f.liquidity);
      expect(PositionMath.getToken0Amount(f.tickCurrent, f.tickLower, f.tickUpper, sqrt, liquidity).toString()).toBe(
        f.token0,
      );
      expect(PositionMath.getToken1Amount(f.tickCurrent, f.tickLower, f.tickUpper, sqrt, liquidity).toString()).toBe(
        f.token1,
      );
    }
  });

  it('builds the same prices', () => {
    for (const f of fixtures.prices) {
      const base = tokens[f.base] as Token;
      const quote = tokens[f.quote] as Token;
      expect(priceOut(tickToPrice(base, quote, f.tick))).toEqual(f.tickToPrice);
      expect(priceOut(sqrtRatioX96ToPrice(BigInt(f.sqrtRatioX96), base, quote))).toEqual(f.sqrtRatioX96ToPrice);
    }
  });

  it('derives the same pool ids and decodes the same pool keys', () => {
    for (const pool of fixtures.pools) {
      expect(getPoolId(pool.poolKey as PoolKey)).toBe(pool.poolId);
      expect(decodePoolKey(pool.encodedPoolKey as EncodedPoolKey)).toEqual(pool.decoded);
    }
    expect(getPoolId(fixtures.binPool.poolKey as PoolKey)).toBe(fixtures.binPool.poolId);
  });

  it('encodes the same position-manager calldata', () => {
    const recipient = fixtures.recipient as Address;
    for (const pool of fixtures.pools) {
      const poolKey = pool.poolKey as PoolKey<'CL'>;
      const a = args(pool.args);
      const positionConfig = { poolKey, tickLower: a.tickLower, tickUpper: a.tickUpper };
      expect(
        encodeCLPositionManagerMintCalldata(
          positionConfig,
          a.liquidity,
          recipient,
          a.amount0Max,
          a.amount1Max,
          a.deadline,
          a.hookData,
        ),
      ).toBe(pool.mint);
      expect(
        encodeCLPositionManagerIncreaseLiquidityCalldata(
          a.tokenId,
          positionConfig,
          a.liquidity,
          a.amount0Max,
          a.amount1Max,
          recipient,
          a.hookData,
          a.deadline,
        ),
      ).toBe(pool.increase);
      expect(
        encodeCLPositionManagerDecreaseLiquidityCalldata({
          tokenId: a.tokenId,
          poolKey,
          liquidity: a.decreaseLiquidity,
          amount0Min: a.amount0Max,
          amount1Min: a.amount1Max,
          hookData: a.hookData,
          deadline: a.deadline,
        }),
      ).toBe(pool.decrease);
    }
  });

  it('does not mutate the caller pool key when minting', () => {
    const pool = fixtures.pools.find(p => !('hooks' in p.poolKey));
    const poolKey = structuredClone(pool?.poolKey) as PoolKey<'CL'>;
    encodeCLPositionManagerMintCalldata(
      { poolKey, tickLower: -60, tickUpper: 60 },
      1n,
      fixtures.recipient as Address,
      1n,
      1n,
      1n,
    );
    expect(poolKey.hooks).toBeUndefined();
  });
});

describe('division by zero', () => {
  it('throws instead of hanging when the denominator is zero', () => {
    const fraction = new Fraction(5n, 0n);
    expect(() => fraction.toSignificant(6)).toThrow('Division by zero');
    expect(() => fraction.toFixed(4)).toThrow('Division by zero');
  });
});
