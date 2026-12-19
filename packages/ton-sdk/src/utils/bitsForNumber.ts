/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/** Bits an unsigned integer needs (upstream also has an `int` mode, which nothing here uses). */
export function bitsForUint(src: bigint | number): number {
  const v = BigInt(src);
  if (v < 0) {
    throw Error(`value is negative. Got ${src}`);
  }
  return v.toString(2).length;
}
