/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { subBuffer } from '../utils/subBuffer.js';

/** No bits; a function, not a constant, so it runs nothing when the module loads. */
export function emptyBits(): BitString {
  return new BitString(Buffer.alloc(0), 0, 0);
}

/** An immutable, big-endian view of `length` bits of a buffer starting at bit `offset`. */
export class BitString {
  private readonly _offset: number;
  private readonly _length: number;
  private readonly _data: Buffer;

  /** `data` is expected NOT to be modified afterwards. */
  constructor(data: Buffer, offset: number, length: number) {
    if (length < 0) {
      throw new Error(`Length ${length} is out of bounds`);
    }
    this._length = length;
    this._data = data;
    this._offset = offset;
  }

  get length(): number {
    return this._length;
  }

  at(index: number): boolean {
    if (index >= this._length) {
      throw new Error(`Index ${index} > ${this._length} is out of bounds`);
    }
    if (index < 0) {
      throw new Error(`Index ${index} < 0 is out of bounds`);
    }
    const byteIndex = (this._offset + index) >> 3;
    const bitIndex = 7 - ((this._offset + index) % 8); // big endian
    return ((this._data[byteIndex] ?? 0) & (1 << bitIndex)) !== 0;
  }

  substring(offset: number, length: number): BitString {
    if (offset > this._length) {
      throw new Error(`Offset(${offset}) > ${this._length} is out of bounds`);
    }
    if (offset < 0) {
      throw new Error(`Offset(${offset}) < 0 is out of bounds`);
    }
    if (length === 0) {
      return emptyBits();
    }
    if (offset + length > this._length) {
      throw new Error(`Offset ${offset} + Length ${length} > ${this._length} is out of bounds`);
    }
    return new BitString(this._data, this._offset + offset, length);
  }

  /** A view of the bits without copying, or `null` when they are not byte aligned. */
  subbuffer(offset: number, length: number): Buffer | null {
    if (offset > this._length) {
      throw new Error(`Offset ${offset} is out of bounds`);
    }
    if (offset < 0) {
      throw new Error(`Offset ${offset} is out of bounds`);
    }
    if (offset + length > this._length) {
      throw new Error(`Offset + Length = ${offset + length} is out of bounds`);
    }
    if (length % 8 !== 0) {
      return null;
    }
    if ((this._offset + offset) % 8 !== 0) {
      return null;
    }
    const start = (this._offset + offset) >> 3;
    const end = start + (length >> 3);
    return subBuffer(this._data, start, end);
  }
}
