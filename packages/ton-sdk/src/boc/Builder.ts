/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Buffer } from 'buffer';
import type { Address } from '../address/Address.js';
import type { Maybe } from '../utils/maybe.js';
import { BitBuilder } from './BitBuilder.js';
import type { BitString } from './BitString.js';
import { Cell } from './Cell.js';
import type { Slice } from './Slice.js';

export function beginCell(): Builder {
  return new Builder();
}

/** Writes bits and references into a new cell. */
export class Builder {
  private _bits: BitBuilder;
  private _refs: Cell[];

  constructor() {
    this._bits = new BitBuilder();
    this._refs = [];
  }

  /** Bits written so far. */
  get bits(): number {
    return this._bits.length;
  }

  /** References written so far. */
  get refs(): number {
    return this._refs.length;
  }

  get availableBits(): number {
    return 1023 - this.bits;
  }

  storeBit(value: boolean | number): this {
    this._bits.writeBit(value);
    return this;
  }

  storeBits(src: BitString): this {
    this._bits.writeBits(src);
    return this;
  }

  storeBuffer(src: Buffer, bytes?: Maybe<number>): this {
    if (bytes !== undefined && bytes !== null && src.length !== bytes) {
      throw Error(`Buffer length ${src.length} is not equal to ${bytes}`);
    }
    this._bits.writeBuffer(src);
    return this;
  }

  storeUint(value: bigint | number, bits: number): this {
    this._bits.writeUint(value, bits);
    return this;
  }

  storeInt(value: bigint | number, bits: number): this {
    this._bits.writeInt(value, bits);
    return this;
  }

  storeCoins(amount: number | bigint): this {
    this._bits.writeCoins(amount);
    return this;
  }

  storeAddress(address: Maybe<Address>): this {
    this._bits.writeAddress(address);
    return this;
  }

  storeRef(cell: Cell | Builder): this {
    if (this._refs.length >= 4) {
      throw new Error('Too many references');
    }
    if (cell instanceof Cell) {
      this._refs.push(cell);
    } else if (cell instanceof Builder) {
      this._refs.push(cell.endCell());
    } else {
      throw new Error('Invalid argument');
    }
    return this;
  }

  storeMaybeRef(cell?: Maybe<Cell | Builder>): this {
    if (cell) {
      this.storeBit(1);
      this.storeRef(cell);
    } else {
      this.storeBit(0);
    }
    return this;
  }

  storeSlice(src: Slice): this {
    const c = src.clone();
    if (c.remainingBits > 0) {
      this.storeBits(c.loadBits(c.remainingBits));
    }
    while (c.remainingRefs > 0) {
      this.storeRef(c.loadRef());
    }
    return this;
  }

  storeBuilder(src: Builder): this {
    return this.storeSlice(src.endCell().beginParse());
  }

  store(writer: (builder: Builder) => void): this {
    writer(this);
    return this;
  }

  endCell(): Cell {
    return new Cell({ bits: this._bits.build(), refs: this._refs });
  }
}
