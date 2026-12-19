// Captures parity fixtures from the upstream PancakeSwap SDK releases this package was taken from.
// Usage: node scripts/capture-fixtures.mjs <dir with @pancakeswap/{swap-sdk-core,v3-sdk,infinity-sdk} installed>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const upstreamDir = resolve(process.argv[2] ?? '');
const require = createRequire(join(upstreamDir, 'package.json'));
const core = require('@pancakeswap/swap-sdk-core');
const v3 = require('@pancakeswap/v3-sdk');
const infinity = require('@pancakeswap/infinity-sdk');
const versions = Object.fromEntries(
  ['swap-sdk-core', 'v3-sdk', 'infinity-sdk'].map(name => [
    `@pancakeswap/${name}`,
    require(`@pancakeswap/${name}/package.json`).version,
  ]),
);

// Deterministic pseudo-random bigints (xorshift64*), so the fixture set is reproducible.
let seed = 0x9e3779b97f4a7c15n;
const mask64 = (1n << 64n) - 1n;
function next() {
  seed ^= seed >> 12n;
  seed ^= (seed << 25n) & mask64;
  seed ^= seed >> 27n;
  return (seed * 0x2545f4914f6cdd1dn) & mask64;
}
const randBits = bits => {
  let v = 0n;
  for (let i = 0; i < bits; i += 64) v = (v << 64n) | next();
  return v & ((1n << BigInt(bits)) - 1n);
};
const randInt = (min, max) => min + Number(next() % BigInt(max - min + 1));
const str = v => (typeof v === 'bigint' ? v.toString() : v);

const MIN_TICK = v3.TickMath.MIN_TICK;
const MAX_TICK = v3.TickMath.MAX_TICK;

// --- Fraction / Price formatting ---------------------------------------------------------------
const formats = [
  undefined,
  { decimalSeparator: ',' },
  { groupSeparator: ' ', groupSize: 3, secondaryGroupSize: 2, fractionGroupSeparator: ' ', fractionGroupSize: 2 },
];
const fractions = [];
const fractionInputs = [
  [1n, 3n],
  [2n, 3n],
  [5n, 2n],
  [-5n, 2n],
  [-1n, 3n],
  [-1n, 1000n],
  [0n, 7n],
  [123456789123456789n, 1000n],
  [10n ** 30n, 7n],
  [7n, 10n ** 30n],
  [12345n, 100000n],
  [1234449999n, 10000000000n],
];
for (let i = 0; i < 12; i++) {
  const sign = next() % 5n === 0n ? -1n : 1n;
  fractionInputs.push([sign * randBits(randInt(1, 200)), randBits(randInt(1, 200)) + 1n]);
}
for (const [numerator, denominator] of fractionInputs) {
  const f = new core.Fraction(numerator, denominator);
  const significant = [];
  const fixed = [];
  for (const digits of [1, 4, 6, 18]) {
    for (const rounding of [0, 1, 2]) {
      for (const [formatIndex, format] of formats.entries()) {
        significant.push([digits, rounding, formatIndex, f.toSignificant(digits, format, rounding)]);
      }
    }
  }
  for (const places of [0, 2, 6, 18]) {
    for (const rounding of [0, 1, 2]) {
      for (const [formatIndex, format] of formats.entries()) {
        fixed.push([places, rounding, formatIndex, f.toFixed(places, format, rounding)]);
      }
    }
  }
  fractions.push({ numerator: str(numerator), denominator: str(denominator), significant, fixed });
}

// --- Tick math ------------------------------------------------------------------------------------
const ticks = [MIN_TICK, MIN_TICK + 1, -1, 0, 1, MAX_TICK - 1, MAX_TICK];
for (let i = 0; i < 60; i++) ticks.push(randInt(MIN_TICK, MAX_TICK));
const tickMath = ticks.map(tick => ({ tick, sqrtRatioX96: str(v3.TickMath.getSqrtRatioAtTick(tick)) }));
const sqrtRatios = [v3.TickMath.MIN_SQRT_RATIO, v3.TickMath.MAX_SQRT_RATIO - 1n];
for (let i = 0; i < 60; i++) {
  sqrtRatios.push(
    v3.TickMath.MIN_SQRT_RATIO + (randBits(160) % (v3.TickMath.MAX_SQRT_RATIO - v3.TickMath.MIN_SQRT_RATIO)),
  );
}
const tickAtSqrtRatio = sqrtRatios.map(r => ({ sqrtRatioX96: str(r), tick: v3.TickMath.getTickAtSqrtRatio(r) }));

// --- Liquidity and position math -----------------------------------------------------------------
const liquidity = [];
const positions = [];
for (let i = 0; i < 60; i++) {
  const a = randInt(-200000, 200000);
  const b = randInt(-200000, 200000);
  if (a === b) continue;
  const current = randInt(Math.min(a, b) - 5000, Math.max(a, b) + 5000);
  const [sa, sb, sc] = [a, b, current].map(t => v3.TickMath.getSqrtRatioAtTick(t));
  const amount0 = randBits(randInt(1, 120));
  const amount1 = randBits(randInt(1, 120));
  liquidity.push({
    sqrtRatioAX96: str(sa),
    sqrtRatioBX96: str(sb),
    sqrtRatioCurrentX96: str(sc),
    amount0: str(amount0),
    amount1: str(amount1),
    amount0Precise: str(v3.maxLiquidityForAmount0Precise(sa, sb, amount0)),
    amount1Only: str(v3.maxLiquidityForAmount1(sa, sb, amount1)),
    precise: str(v3.maxLiquidityForAmounts(sc, sa, sb, amount0, amount1, true)),
    imprecise: str(v3.maxLiquidityForAmounts(sc, sa, sb, amount0, amount1, false)),
  });
  const [tickLower, tickUpper] = a < b ? [a, b] : [b, a];
  const liq = randBits(randInt(1, 128));
  positions.push({
    tickCurrent: current,
    tickLower,
    tickUpper,
    sqrtRatioX96: str(sc),
    liquidity: str(liq),
    token0: str(v3.PositionMath.getToken0Amount(current, tickLower, tickUpper, sc, liq)),
    token1: str(v3.PositionMath.getToken1Amount(current, tickLower, tickUpper, sc, liq)),
  });
}

// --- Prices from ticks and sqrt prices ------------------------------------------------------------
const tokenSpecs = [
  ['0x0000000000000000000000000000000000000001', 18, 'A', 'Token A'],
  ['0xAbCdEf0000000000000000000000000000000002', 6, 'B', 'Token B'],
  ['0x00000000000000000000000000000000000000ff', 8, 'C', undefined],
];
const token = ([address, decimals, symbol, name]) => new core.Token(146, address, decimals, symbol, name);
const priceOut = p => ({
  numerator: str(p.numerator),
  denominator: str(p.denominator),
  baseCurrency: p.baseCurrency.address,
  quoteCurrency: p.quoteCurrency.address,
  significant: p.toSignificant(6),
  fixed: p.toFixed(),
  invertedSignificant: p.invert().toSignificant(8),
});
const prices = [];
for (let i = 0; i < 30; i++) {
  const baseIndex = randInt(0, 2);
  const quoteIndex = (baseIndex + randInt(1, 2)) % 3;
  const tick = randInt(-300000, 300000);
  const sqrt = v3.TickMath.getSqrtRatioAtTick(randInt(-300000, 300000));
  const base = token(tokenSpecs[baseIndex]);
  const quote = token(tokenSpecs[quoteIndex]);
  prices.push({
    base: baseIndex,
    quote: quoteIndex,
    tick,
    sqrtRatioX96: str(sqrt),
    tickToPrice: priceOut(v3.tickToPrice(base, quote, tick)),
    sqrtRatioX96ToPrice: priceOut(v3.sqrtRatioX96ToPrice(sqrt, base, quote)),
  });
}

// --- Infinity pool keys and calldata ---------------------------------------------------------------
const poolManager = '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b';
const hookCombos = [
  undefined,
  {},
  { beforeSwap: true, afterSwap: true },
  { beforeInitialize: true, afterAddLiquidity: true, beforeRemoveLiquidity: true, afterBurnReturnsDelta: true },
];
const poolKeys = [];
for (const [i, hooksRegistration] of hookCombos.entries()) {
  for (const tickSpacing of [1, 60, 32767]) {
    poolKeys.push({
      currency0: i === 1 ? '0x0000000000000000000000000000000000000000' : '0x039e2fb66102314ce7b64ce5ce3e5183bc94ad38',
      currency1: '0x29219dd400f2bf60e5a23d13be72b486d4038894',
      hooks: i === 0 ? undefined : '0x1c35a6ba0a4d4b4d02e1e4d3dd2e1ea5e0a2b7d1',
      poolManager,
      fee: [100, 500, 3000, 8388608][i] ?? 0,
      parameters: hooksRegistration === undefined ? { tickSpacing } : { tickSpacing, hooksRegistration },
    });
  }
}
const binKey = { ...poolKeys[2], parameters: { binStep: 25, hooksRegistration: { beforeSwap: true } } };
const recipient = '0x5b38da6a701c568545dcfcb03fcb875f56beddc4';
const maxDeadline = 2n ** 256n - 1n;
const pools = poolKeys.map((poolKey, i) => {
  const encoded = infinity.encodePoolKey(poolKey);
  const args = {
    tokenId: BigInt(i + 1),
    tickLower: -600 - i * 60,
    tickUpper: 600 + i * 60,
    liquidity: randBits(100),
    amount0Max: randBits(90),
    amount1Max: randBits(90),
    deadline: i % 2 ? maxDeadline : 1_900_000_000n,
    hookData: i % 3 ? '0x' : '0xdeadbeef',
    decreaseLiquidity: i % 2 ? 0n : randBits(100),
  };
  const positionConfig = () => ({
    poolKey: structuredClone(poolKey),
    tickLower: args.tickLower,
    tickUpper: args.tickUpper,
  });
  return {
    poolKey,
    encodedPoolKey: encoded,
    poolId: infinity.getPoolId(poolKey),
    decoded: infinity.decodePoolKey(encoded, 'CL'),
    args,
    mint: infinity.encodeCLPositionManagerMintCalldata(
      positionConfig(),
      args.liquidity,
      recipient,
      args.amount0Max,
      args.amount1Max,
      args.deadline,
      args.hookData,
    ),
    increase: infinity.encodeCLPositionManagerIncreaseLiquidityCalldata(
      args.tokenId,
      positionConfig(),
      args.liquidity,
      args.amount0Max,
      args.amount1Max,
      recipient,
      args.hookData,
      args.deadline,
    ),
    decrease: infinity.encodeCLPositionManagerDecreaseLiquidityCalldata({
      tokenId: args.tokenId,
      poolKey: structuredClone(poolKey),
      liquidity: args.decreaseLiquidity,
      amount0Min: args.amount0Max,
      amount1Min: args.amount1Max,
      recipient,
      hookData: args.hookData,
      deadline: args.deadline,
    }),
  };
});

const fixtures = {
  upstream: versions,
  fractions,
  tickMath,
  tickAtSqrtRatio,
  liquidity,
  positions,
  tokens: tokenSpecs,
  prices,
  binPool: { poolKey: binKey, poolId: infinity.getPoolId(binKey) },
  recipient,
  pools,
};
const json = JSON.stringify(fixtures, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
writeFileSync(new URL('../test/fixtures/upstream.json', import.meta.url), `${json}\n`);
console.log('wrote test/fixtures/upstream.json from', versions);
