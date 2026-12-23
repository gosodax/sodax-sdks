import { MaxUint256 } from '../core/constants.js';
import { invariant } from '../core/invariant.js';

export function mostSignificantBit(x: bigint): number {
  invariant(x > 0n, 'ZERO');
  invariant(x <= MaxUint256, 'MAX');
  let msb = 0;
  for (const power of [128, 64, 32, 16, 8, 4, 2, 1]) {
    const shifted = x >> BigInt(power);
    if (shifted > 0n) {
      x = shifted;
      msb += power;
    }
  }
  return msb;
}
