import { getAmount0Delta, getAmount1Delta } from './sqrtPriceMath.js';
import { getSqrtRatioAtTick } from './tickMath.js';

/** The token0 amount a position of `liquidity` between the two ticks holds at the current price. */
export function getToken0Amount(
  tickCurrent: number,
  tickLower: number,
  tickUpper: number,
  sqrtRatioX96: bigint,
  liquidity: bigint,
): bigint {
  if (tickCurrent < tickLower) {
    return getAmount0Delta(getSqrtRatioAtTick(tickLower), getSqrtRatioAtTick(tickUpper), liquidity, false);
  }
  if (tickCurrent < tickUpper) {
    return getAmount0Delta(sqrtRatioX96, getSqrtRatioAtTick(tickUpper), liquidity, false);
  }
  return 0n;
}

/** The token1 amount a position of `liquidity` between the two ticks holds at the current price. */
export function getToken1Amount(
  tickCurrent: number,
  tickLower: number,
  tickUpper: number,
  sqrtRatioX96: bigint,
  liquidity: bigint,
): bigint {
  if (tickCurrent < tickLower) {
    return 0n;
  }
  if (tickCurrent < tickUpper) {
    return getAmount1Delta(getSqrtRatioAtTick(tickLower), sqrtRatioX96, liquidity, false);
  }
  return getAmount1Delta(getSqrtRatioAtTick(tickLower), getSqrtRatioAtTick(tickUpper), liquidity, false);
}
