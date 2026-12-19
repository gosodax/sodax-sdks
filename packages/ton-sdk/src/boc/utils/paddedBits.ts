/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Buffer } from 'buffer';
import { BitBuilder } from '../BitBuilder.js';
import type { BitString } from '../BitString.js';

export function bitsToPaddedBuffer(bits: BitString): Buffer {
  // Create builder
  const builder = new BitBuilder(Math.ceil(bits.length / 8) * 8);
  builder.writeBits(bits);

  // Apply padding
  const padding = Math.ceil(bits.length / 8) * 8 - bits.length;
  for (let i = 0; i < padding; i++) {
    if (i === 0) {
      builder.writeBit(1);
    } else {
      builder.writeBit(0);
    }
  }

  return builder.buffer();
}
