/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';

const POLY = 0x82f63b78;

export function crc32c(source: Buffer): Buffer {
  let crc = 0 ^ 0xffffffff;
  for (const byte of source) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ POLY : crc >>> 1;
    }
  }
  crc = crc ^ 0xffffffff;

  // Convert endianness
  const res = Buffer.alloc(4);
  res.writeInt32LE(crc, 0);
  return res;
}
