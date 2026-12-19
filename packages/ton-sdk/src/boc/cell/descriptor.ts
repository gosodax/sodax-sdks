/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import type { BitString } from '../BitString.js';
import type { Cell } from '../Cell.js';
import { bitsToPaddedBuffer } from '../utils/paddedBits.js';

/** d1 of an ordinary, level-0 cell: just its reference count. */
export function getRefsDescriptor(refs: Cell[]): number {
  return refs.length;
}

export function getBitsDescriptor(bits: BitString): number {
  const len = bits.length;
  return Math.ceil(len / 8) + Math.floor(len / 8);
}

/** The bytes an ordinary cell's hash is taken over: descriptors, padded data, child depths, child hashes. */
export function getRepr(bits: BitString, refs: Cell[]): Buffer {
  const bitsLen = Math.ceil(bits.length / 8);
  const repr = Buffer.alloc(2 + bitsLen + (2 + 32) * refs.length);
  let reprCursor = 0;
  repr[reprCursor++] = getRefsDescriptor(refs);
  repr[reprCursor++] = getBitsDescriptor(bits);
  bitsToPaddedBuffer(bits).copy(repr, reprCursor);
  reprCursor += bitsLen;
  for (const c of refs) {
    const childDepth = c.depth();
    repr[reprCursor++] = Math.floor(childDepth / 256);
    repr[reprCursor++] = childDepth % 256;
  }
  for (const c of refs) {
    c.hash().copy(repr, reprCursor);
    reprCursor += 32;
  }
  return repr;
}
