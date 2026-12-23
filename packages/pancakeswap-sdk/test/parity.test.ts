import { describe, expect, it } from 'vitest';
import { type Address, type Hex, isAddress, isHex } from 'viem';
import { Fraction } from '../src/core/fraction.js';
import { Rounding } from '../src/core/constants.js';
import type { NumberFormat } from '../src/core/format.js';
import { Token } from '../src/core/token.js';
import {
  decodePoolKey,
  encodeCLPositionManagerDecreaseLiquidityCalldata,
  encodeCLPositionManagerIncreaseLiquidityCalldata,
  encodeCLPositionManagerMintCalldata,
  getPoolId,
  getSqrtRatioAtTick,
  getTickAtSqrtRatio,
  getToken0Amount,
  getToken1Amount,
  maxLiquidityForAmount0Precise,
  maxLiquidityForAmount1,
  maxLiquidityForAmounts,
  type Price,
  sqrtRatioX96ToPrice,
  tickToPrice,
} from '../src/index.js';
import type { BinPoolParameter, CLPoolParameter, EncodedPoolKey, PoolKey } from '../src/infinity/types.js';
import fixtures from './fixtures/upstream.json' with { type: 'json' };

// Must match `formats` in scripts/capture-fixtures.mjs.
const formats: (NumberFormat | undefined)[] = [
  undefined,
  { decimalSeparator: ',' },
  { groupSeparator: ' ', groupSize: 3, secondaryGroupSize: 2, fractionGroupSeparator: ' ', fractionGroupSize: 2 },
];

const address = (value: string): Address => {
  if (!isAddress(value, { strict: false })) throw new Error(`fixture value is not an address: ${value}`);
  return value;
};

const hex = (value: string): Hex => {
  if (!isHex(value)) throw new Error(`fixture value is not hex: ${value}`);
  return value;
};

const num = (value: unknown): number => {
  if (typeof value !== 'number') throw new Error(`fixture value is not a number: ${String(value)}`);
  return value;
};

const roundingMode = (value: unknown): Rounding => {
  const mode = Object.values(Rounding).find(known => known === value);
  if (mode === undefined) throw new Error(`fixture value is not a rounding mode: ${String(value)}`);
  return mode;
};

const str = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error(`fixture value is not a string: ${String(value)}`);
  return value;
};

const at = <T>(items: readonly T[], index: number): T => {
  const item = items[index];
  if (item === undefined) throw new Error(`fixture index out of range: ${index}`);
  return item;
};

type PoolKeyFixture = {
  currency0: string;
  currency1: string;
  hooks?: string;
  poolManager: string;
  fee: number;
};

const poolKeyBase = (raw: PoolKeyFixture) => ({
  currency0: address(raw.currency0),
  currency1: address(raw.currency1),
  ...(raw.hooks === undefined ? {} : { hooks: address(raw.hooks) }),
  poolManager: address(raw.poolManager),
  fee: raw.fee,
});

const clPoolKey = (raw: PoolKeyFixture & { parameters: CLPoolParameter }): PoolKey<'CL'> => ({
  ...poolKeyBase(raw),
  parameters: raw.parameters,
});

const binPoolKey = (raw: PoolKeyFixture & { parameters: BinPoolParameter }): PoolKey<'Bin'> => ({
  ...poolKeyBase(raw),
  parameters: raw.parameters,
});

const encodedPoolKey = (raw: PoolKeyFixture & { hooks: string; parameters: string }): EncodedPoolKey => ({
  ...poolKeyBase(raw),
  hooks: address(raw.hooks),
  parameters: hex(raw.parameters),
});

const tokens = fixtures.tokens.map(
  ([tokenAddress, decimals, symbol, name]) =>
    new Token(146, address(str(tokenAddress)), num(decimals), str(symbol), name == null ? undefined : str(name)),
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
  hookData: hex(raw.hookData),
  decreaseLiquidity: BigInt(raw.decreaseLiquidity),
});

describe(`parity with ${Object.entries(fixtures.upstream)
  .map(([name, version]) => `${name}@${version}`)
  .join(', ')}`, () => {
  it('formats fractions the same', () => {
    for (const { numerator, denominator, significant, fixed } of fixtures.fractions) {
      const fraction = new Fraction(numerator, denominator);
      for (const [digits, rounding, formatIndex, expected] of significant) {
        expect(fraction.toSignificant(num(digits), formats[num(formatIndex)], roundingMode(rounding))).toBe(expected);
      }
      for (const [places, rounding, formatIndex, expected] of fixed) {
        expect(fraction.toFixed(num(places), formats[num(formatIndex)], roundingMode(rounding))).toBe(expected);
      }
    }
  });

  it('computes the same tick math', () => {
    for (const { tick, sqrtRatioX96 } of fixtures.tickMath) {
      expect(getSqrtRatioAtTick(tick).toString()).toBe(sqrtRatioX96);
    }
    for (const { sqrtRatioX96, tick } of fixtures.tickAtSqrtRatio) {
      expect(getTickAtSqrtRatio(BigInt(sqrtRatioX96))).toBe(tick);
    }
  });

  it('computes the same liquidity', () => {
    for (const f of fixtures.liquidity) {
      const a = BigInt(f.sqrtRatioAX96);
      const b = BigInt(f.sqrtRatioBX96);
      const current = BigInt(f.sqrtRatioCurrentX96);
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
      expect(getToken0Amount(f.tickCurrent, f.tickLower, f.tickUpper, sqrt, liquidity).toString()).toBe(f.token0);
      expect(getToken1Amount(f.tickCurrent, f.tickLower, f.tickUpper, sqrt, liquidity).toString()).toBe(f.token1);
    }
  });

  it('builds the same prices', () => {
    for (const f of fixtures.prices) {
      const base = at(tokens, f.base);
      const quote = at(tokens, f.quote);
      expect(priceOut(tickToPrice(base, quote, f.tick))).toEqual(f.tickToPrice);
      expect(priceOut(sqrtRatioX96ToPrice(BigInt(f.sqrtRatioX96), base, quote))).toEqual(f.sqrtRatioX96ToPrice);
    }
  });

  it('derives the same pool ids and decodes the same pool keys', () => {
    for (const pool of fixtures.pools) {
      expect(getPoolId(clPoolKey(pool.poolKey))).toBe(pool.poolId);
      expect(decodePoolKey(encodedPoolKey(pool.encodedPoolKey))).toEqual(pool.decoded);
    }
    expect(getPoolId(binPoolKey(fixtures.binPool.poolKey))).toBe(fixtures.binPool.poolId);
  });

  it('encodes the same position-manager calldata', () => {
    const recipient = address(fixtures.recipient);
    for (const pool of fixtures.pools) {
      const poolKey = clPoolKey(pool.poolKey);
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
    if (!pool) throw new Error('fixtures have no pool without hooks');
    const poolKey = clPoolKey(pool.poolKey);
    encodeCLPositionManagerMintCalldata(
      { poolKey, tickLower: -60, tickUpper: 60 },
      1n,
      address(fixtures.recipient),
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
