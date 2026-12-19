/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2.js';
import { BitReader } from './BitReader.js';
import { BitString } from './BitString.js';
import { getRepr } from './cell/descriptor.js';
import { deserializeBoc, serializeBoc } from './cell/serialization.js';
import { Slice } from './Slice.js';

/**
 * An ordinary TON cell: up to 1023 bits and 4 references. Exotic cells (pruned branches, Merkle proofs and
 * updates, libraries) are not supported; upstream's level-mask machinery reduces to level 0 without them.
 */
export class Cell {
  static readonly EMPTY = new Cell();

  static fromBoc(src: Buffer): Cell[] {
    return deserializeBoc(src);
  }

  readonly bits: BitString;
  readonly refs: Cell[];
  private readonly _hash: Buffer;
  private readonly _depth: number;

  constructor(opts?: { bits?: BitString; refs?: Cell[] }) {
    const bits = opts?.bits ?? BitString.EMPTY;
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
