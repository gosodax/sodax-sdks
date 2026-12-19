/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { ed25519 } from '@noble/curves/ed25519.js';

/** An ed25519 key pair in TweetNaCl layout: `secretKey` is the 32-byte seed followed by the public key. */
export type KeyPair = { publicKey: Buffer; secretKey: Buffer };

export function keyPairFromSeed(secretKey: Buffer): KeyPair {
  if (secretKey.length !== 32) {
    throw new Error('Seed must be 32 bytes');
  }
  const publicKey = Buffer.from(ed25519.getPublicKey(secretKey));
  return { publicKey, secretKey: Buffer.concat([secretKey, publicKey]) };
}

/** Detached ed25519 signature of `data`; `secretKey` is a {@link KeyPair} secret key. */
export function sign(data: Buffer, secretKey: Buffer): Buffer {
  if (secretKey.length !== 64) {
    throw new Error('Secret key must be 64 bytes');
  }
  return Buffer.from(ed25519.sign(data, secretKey.subarray(0, 32)));
}
