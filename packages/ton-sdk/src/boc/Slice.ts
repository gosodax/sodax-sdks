/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Buffer } from 'buffer';
import type { Address } from '../address/Address.js';
import type { BitReader } from './BitReader.js';
import type { BitString } from './BitString.js';
import { Cell } from './Cell.js';

/** A read cursor over a cell's bits and references. */
export class Slice {
  private _reader: BitReader;
  private _refs: Cell[];
  private _refsOffset: number;

  constructor(reader: BitReader, refs: Cell[]) {
    this._reader = reader.clone();
    this._refs = [...refs];
    this._refsOffset = 0;
  }

  get remainingBits(): number {
    return this._reader.remaining;
  }

  get remainingRefs(): number {
    return this._refs.length - this._refsOffset;
  }

  loadBit(): boolean {
    return this._reader.loadBit();
  }

  loadBits(bits: number): BitString {
    return this._reader.loadBits(bits);
  }

  loadUint(bits: number): number {
    return this._reader.loadUint(bits);
  }

  loadUintBig(bits: number): bigint {
    return this._reader.loadUintBig(bits);
  }

  loadCoins(): bigint {
    return this._reader.loadCoins();
  }

  loadAddress(): Address {
    return this._reader.loadAddress();
  }

  loadRef(): Cell {
    const ref = this._refs[this._refsOffset];
    if (!ref) {
      throw new Error('No more references');
    }
    this._refsOffset++;
    return ref;
  }

  loadBuffer(bytes: number): Buffer {
    return this._reader.loadBuffer(bytes);
  }

  /** The remaining bits and references as a new cell. */
  asCell(): Cell {
    const rest = this.clone();
    const bits = rest.loadBits(rest.remainingBits);
    return new Cell({ bits, refs: rest._refs.slice(rest._refsOffset) });
  }

  clone(): Slice {
    const res = new Slice(this._reader, this._refs);
    res._refsOffset = this._refsOffset;
    return res;
  }
}
