/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { Address } from '../address/Address.js';
import type { BitString } from './BitString.js';

export class BitReader {
  private _bits: BitString;
  private _offset: number;

  constructor(bits: BitString, offset = 0) {
    this._bits = bits;
    this._offset = offset;
  }

  get remaining(): number {
    return this._bits.length - this._offset;
  }

  skip(bits: number): void {
    if (bits < 0 || this._offset + bits > this._bits.length) {
      throw new Error(`Index ${this._offset + bits} is out of bounds`);
    }
    this._offset += bits;
  }

  loadBit(): boolean {
    const r = this._bits.at(this._offset);
    this._offset++;
    return r;
  }

  loadBits(bits: number): BitString {
    const r = this._bits.substring(this._offset, bits);
    this._offset += bits;
    return r;
  }

  loadBuffer(bytes: number): Buffer {
    const buf = this._preloadBuffer(bytes, this._offset);
    this._offset += bytes * 8;
    return buf;
  }

  loadUint(bits: number): number {
    return this._toSafeInteger(this.loadUintBig(bits), 'loadUintBig');
  }

  loadUintBig(bits: number): bigint {
    const loaded = this._preloadUint(bits, this._offset);
    this._offset += bits;
    return loaded;
  }

  loadCoins(): bigint {
    const size = this.loadUint(4);
    return this.loadUintBig(size * 8);
  }

  loadAddress(): Address {
    const type = Number(this._preloadUint(2, this._offset));
    if (type === 2) {
      return this._loadInternalAddress();
    }
    throw new Error(`Invalid address: ${type}`);
  }

  /** Reads `bits` (a whole number of bytes) whose tail is completion-tag padded, dropping the padding. */
  loadPaddedBits(bits: number): BitString {
    if (bits % 8 !== 0) {
      throw new Error('Invalid number of bits');
    }
    let length = bits;
    while (true) {
      if (this._bits.at(this._offset + length - 1)) {
        length--;
        break;
      }
      length--;
    }
    const r = this._bits.substring(this._offset, length);
    this._offset += bits;
    return r;
  }

  clone(): BitReader {
    return new BitReader(this._bits, this._offset);
  }

  private _preloadInt(bits: number, offset: number): bigint {
    if (bits === 0) {
      return 0n;
    }
    const sign = this._bits.at(offset);
    let res = 0n;
    for (let i = 0; i < bits - 1; i++) {
      if (this._bits.at(offset + 1 + i)) {
        res += 1n << BigInt(bits - i - 1 - 1);
      }
    }
    if (sign) {
      res = res - (1n << BigInt(bits - 1));
    }
    return res;
  }

  private _preloadUint(bits: number, offset: number): bigint {
    if (bits === 0) {
      return 0n;
    }
    let res = 0n;
    for (let i = 0; i < bits; i++) {
      if (this._bits.at(offset + i)) {
        res += 1n << BigInt(bits - i - 1);
      }
    }
    return res;
  }

  private _preloadBuffer(bytes: number, offset: number): Buffer {
    const fastBuffer = this._bits.subbuffer(offset, bytes * 8);
    if (fastBuffer) {
      return fastBuffer;
    }
    const buf = Buffer.alloc(bytes);
    for (let i = 0; i < bytes; i++) {
      buf[i] = Number(this._preloadUint(8, offset + i * 8));
    }
    return buf;
  }

  private _loadInternalAddress(): Address {
    const type = Number(this._preloadUint(2, this._offset));
    if (type !== 2) {
      throw Error('Invalid address');
    }

    // Anycast: a rewrite prefix replaces the first `rewrite_depth` bits of the hash
    let rewritePfx: bigint | undefined;
    let rewriteDepth: number | undefined;
    if (this._preloadUint(1, this._offset + 2) !== 0n) {
      rewriteDepth = Number(this._preloadUint(5, this._offset + 3));
      rewritePfx = this._preloadUint(rewriteDepth, this._offset + 8);
      this._offset += 5 + rewriteDepth;
    }

    const wc = Number(this._preloadInt(8, this._offset + 3));
    const hash = this._preloadBuffer(32, this._offset + 11);

    if (rewriteDepth !== undefined && rewritePfx !== undefined) {
      const pfx = Number(rewritePfx);
      let byteIndex = 0;
      let bitIndex = 0;
      let bitsRemaining = rewriteDepth;
      while (bitsRemaining > 0) {
        const bitsInThisByte = Math.min(8 - bitIndex, bitsRemaining);
        const mask = ((1 << bitsInThisByte) - 1) << (8 - bitIndex - bitsInThisByte);
        const bits =
          ((pfx >> (bitsRemaining - bitsInThisByte)) & ((1 << bitsInThisByte) - 1)) << (8 - bitIndex - bitsInThisByte);
        hash[byteIndex] = ((hash[byteIndex] ?? 0) & ~mask) | bits;
        bitsRemaining -= bitsInThisByte;
        bitIndex += bitsInThisByte;
        if (bitIndex === 8) {
          byteIndex++;
          bitIndex = 0;
        }
      }
    }

    this._offset += 267;
    return new Address(wc, hash);
  }

  private _toSafeInteger(src: bigint, alt: string): number {
    if (BigInt(Number.MAX_SAFE_INTEGER) < src || src < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new TypeError(`${src} is out of safe integer range. Use ${alt} instead`);
    }
    return Number(src);
  }
}
