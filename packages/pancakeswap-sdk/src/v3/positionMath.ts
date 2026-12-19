import { getAmount0Delta, getAmount1Delta } from './sqrtPriceMath.js';
import { TickMath } from './tickMath.js';

/** The token0 amount a position of `liquidity` between the two ticks holds at the current price. */
function getToken0Amount(
  tickCurrent: number,
  tickLower: number,
  tickUpper: number,
  sqrtRatioX96: bigint,
  liquidity: bigint,
): bigint {
  if (tickCurrent < tickLower) {
    return getAmount0Delta(
      TickMath.getSqrtRatioAtTick(tickLower),
      TickMath.getSqrtRatioAtTick(tickUpper),
      liquidity,
      false,
    );
  }
  if (tickCurrent < tickUpper) {
    return getAmount0Delta(sqrtRatioX96, TickMath.getSqrtRatioAtTick(tickUpper), liquidity, false);
  }
  return 0n;
}

/** The token1 amount a position of `liquidity` between the two ticks holds at the current price. */
function getToken1Amount(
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
    return getAmount1Delta(TickMath.getSqrtRatioAtTick(tickLower), sqrtRatioX96, liquidity, false);
  }
  return getAmount1Delta(
    TickMath.getSqrtRatioAtTick(tickLower),
    TickMath.getSqrtRatioAtTick(tickUpper),
    liquidity,
    false,
  );
}

export const PositionMath = {
  getToken0Amount,
  getToken1Amount,
};
