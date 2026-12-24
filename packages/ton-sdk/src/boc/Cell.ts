/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2.js';
import type { Address } from '../address/Address.js';
import { BitReader } from './BitReader.js';
import { type BitString, emptyBits } from './BitString.js';
import { getRepr } from './cell/descriptor.js';
import { parseBocCells, serializeBoc } from './cell/serialization.js';

/**
 * An ordinary TON cell: up to 1023 bits and 4 references. Exotic cells (pruned branches, Merkle proofs and
 * updates, libraries) are not supported; upstream's level-mask machinery reduces to level 0 without them.
 */
export class Cell {
  static fromBoc(src: Buffer): Cell[] {
    const { cells, roots } = parseBocCells(src);
    const built = new Map<number, Cell>();
    const cellAt = (index: number): Cell => {
      const cell = built.get(index);
      if (!cell) {
        throw Error('Invalid BOC file');
      }
      return cell;
    };

    // References always point forward, so build from the last cell back
    for (const [index, { bits, refs }] of [...cells.entries()].reverse()) {
      built.set(index, new Cell({ bits, refs: refs.map(cellAt) }));
    }
    return roots.map(cellAt);
  }

  readonly bits: BitString;
  readonly refs: Cell[];
  private readonly _hash: Buffer;
  private readonly _depth: number;

  constructor(opts?: { bits?: BitString; refs?: Cell[] }) {
    const bits = opts?.bits ?? emptyBits();
    const refs = opts?.refs ? [...opts.refs] : [];
    if (refs.length > 4) {
      throw new Error('Invalid number of references');
    }
    if (bits.length > 1023) {
      throw new Error(`Bits overflow: ${bits.length} > 1023`);
    }

    let depth = 0;
    for (const c of refs) {
      depth = Math.max(depth, c.depth());
    }
    if (refs.length > 0) {
      depth++;
    }

    this.bits = bits;
    this.refs = refs;
    this._depth = depth;
    this._hash = Buffer.from(sha256(getRepr(bits, refs)));
    Object.freeze(this);
    Object.freeze(this.refs);
    Object.freeze(this.bits);
  }

  beginParse(): Slice {
    return new Slice(new BitReader(this.bits), this.refs);
  }

  /** The representation hash. */
  hash(): Buffer {
    return this._hash;
  }

  depth(): number {
    return this._depth;
  }

  equals(other: Cell): boolean {
    return this.hash().equals(other.hash());
  }

  /** Bag of cells; by default without an index and with a CRC32C, as upstream. */
  toBoc(opts?: { idx?: boolean | null; crc32?: boolean | null }): Buffer {
    return serializeBoc(this, { idx: opts?.idx ?? false, crc32: opts?.crc32 ?? true });
  }
}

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
