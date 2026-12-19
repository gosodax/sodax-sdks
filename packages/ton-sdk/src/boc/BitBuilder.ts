/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { Address } from '../address/Address.js';
import type { Maybe } from '../utils/maybe.js';
import { BitString } from './BitString.js';
import { subBuffer } from '../utils/subBuffer.js';

export class BitBuilder {
  private _buffer: Buffer;
  private _length: number;

  constructor(size = 1023) {
    this._buffer = Buffer.alloc(Math.ceil(size / 8));
    this._length = 0;
  }

  get length(): number {
    return this._length;
  }

  writeBit(value: boolean | number): void {
    const n = this._length;
    if (n > this._buffer.length * 8) {
      throw new Error('BitBuilder overflow');
    }
    if ((typeof value === 'boolean' && value === true) || (typeof value === 'number' && value > 0)) {
      this.orByte((n / 8) | 0, 1 << (7 - (n % 8)));
    }
    this._length++;
  }

  writeBits(src: BitString): void {
    for (let i = 0; i < src.length; i++) {
      this.writeBit(src.at(i));
    }
  }

  writeBuffer(src: Buffer): void {
    // Special case for aligned offsets
    if (this._length % 8 === 0) {
      if (this._length + src.length * 8 > this._buffer.length * 8) {
        throw new Error('BitBuilder overflow');
      }
      src.copy(this._buffer, this._length / 8);
      this._length += src.length * 8;
    } else {
      for (const byte of src) {
        this.writeUint(byte, 8);
      }
    }
  }

  writeUint(value: bigint | number, bits: number): void {
    if (bits < 0 || !Number.isSafeInteger(bits)) {
      throw Error(`invalid bit length. Got ${bits}`);
    }
    const v = BigInt(value);
    if (bits === 0) {
      if (v !== 0n) {
        throw Error(`value is not zero for ${bits} bits. Got ${value}`);
      }
      return;
    }
    const vBits = 1n << BigInt(bits);
    if (v < 0 || v >= vBits) {
      throw Error(`bitLength is too small for a value ${value}. Got ${bits}`);
    }
    if (this._length + bits > this._buffer.length * 8) {
      throw new Error('BitBuilder overflow');
    }

    let remaining = bits;
    const tillByte = 8 - (this._length % 8);
    if (tillByte > 0) {
      const bidx = Math.floor(this._length / 8);
      if (remaining < tillByte) {
        this.orByte(bidx, Number(v) << (tillByte - remaining));
        this._length += remaining;
      } else {
        this.orByte(bidx, Number(v >> BigInt(remaining - tillByte)));
        this._length += tillByte;
      }
    }
    remaining -= tillByte;

    while (remaining > 0) {
      if (remaining >= 8) {
        this._buffer[this._length / 8] = Number((v >> BigInt(remaining - 8)) & 0xffn);
        this._length += 8;
        remaining -= 8;
      } else {
        this._buffer[this._length / 8] = Number((v << BigInt(8 - remaining)) & 0xffn);
        this._length += remaining;
        remaining = 0;
      }
    }
  }

  writeInt(value: bigint | number, bits: number): void {
    let v = BigInt(value);
    if (bits < 0 || !Number.isSafeInteger(bits)) {
      throw Error(`invalid bit length. Got ${bits}`);
    }
    if (bits === 0) {
      if (v !== 0n) {
        throw Error(`value is not zero for ${bits} bits. Got ${value}`);
      }
      return;
    }
    if (bits === 1) {
      if (v !== -1n && v !== 0n) {
        throw Error(`value is not zero or -1 for ${bits} bits. Got ${value}`);
      }
      this.writeBit(v === -1n);
      return;
    }
    const vBits = 1n << (BigInt(bits) - 1n);
    if (v < -vBits || v >= vBits) {
      throw Error(`value is out of range for ${bits} bits. Got ${value}`);
    }
    if (v < 0) {
      this.writeBit(true);
      v = vBits + v;
    } else {
      this.writeBit(false);
    }
    this.writeUint(v, bits - 1);
  }

  writeVarUint(value: number | bigint, bits: number): void {
    const v = BigInt(value);
    if (bits < 0 || !Number.isSafeInteger(bits)) {
      throw Error(`invalid bit length. Got ${bits}`);
    }
    if (v < 0) {
      throw Error(`value is negative. Got ${value}`);
    }
    if (v === 0n) {
      this.writeUint(0, bits);
      return;
    }
    const sizeBytes = Math.ceil(v.toString(2).length / 8);
    this.writeUint(sizeBytes, bits);
    this.writeUint(v, sizeBytes * 8);
  }

  writeCoins(amount: number | bigint): void {
    this.writeVarUint(amount, 4);
  }

  /** Writes `addr_none` for an empty address, otherwise `addr_std` without anycast. */
  writeAddress(address: Maybe<Address>): void {
    if (address === null || address === undefined) {
      this.writeUint(0, 2);
      return;
    }
    if (Address.isAddress(address)) {
      this.writeUint(2, 2);
      this.writeUint(0, 1); // No anycast
      this.writeInt(address.workChain, 8);
      this.writeBuffer(address.hash);
      return;
    }
    throw Error(`Invalid address. Got ${address}`);
  }

  build(): BitString {
    return new BitString(this._buffer, 0, this._length);
  }

  buffer(): Buffer {
    if (this._length % 8 !== 0) {
      throw new Error('BitBuilder buffer is not byte aligned');
    }
    return subBuffer(this._buffer, 0, this._length / 8);
  }

  private orByte(index: number, bits: number): void {
    this._buffer[index] = (this._buffer[index] ?? 0) | bits;
  }
}
