import { Price } from '../core/price.js';
import type { Token } from '../core/token.js';
import { Q192 } from './constants.js';
import { getSqrtRatioAtTick } from './tickMath.js';

/** The price of `baseToken` in `quoteToken` at `tick`; token address order decides which way the ratio reads. */
export function tickToPrice(baseToken: Token, quoteToken: Token, tick: number): Price<Token, Token> {
  return sqrtRatioX96ToPrice(getSqrtRatioAtTick(tick), baseToken, quoteToken);
}

/** The price of `baseToken` in `quoteToken` for a pool's Q64.96 sqrt price. */
export function sqrtRatioX96ToPrice(sqrtRatioX96: bigint, baseToken: Token, quoteToken: Token): Price<Token, Token> {
  const ratioX192 = sqrtRatioX96 * sqrtRatioX96;
  return baseToken.sortsBefore(quoteToken)
    ? new Price(baseToken, quoteToken, Q192, ratioX192)
    : new Price(baseToken, quoteToken, ratioX192, Q192);
}
