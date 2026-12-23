/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Buffer } from 'buffer';
import { bitsForUint } from '../../utils/bitsForNumber.js';
import { crc32c } from '../../utils/crc32c.js';
import { BitBuilder } from '../BitBuilder.js';
import { BitReader } from '../BitReader.js';
import { BitString, emptyBits } from '../BitString.js';
import { Cell } from '../Cell.js';
import { bitsToPaddedBuffer } from '../utils/paddedBits.js';
import { getBitsDescriptor, getRefsDescriptor } from './descriptor.js';
import { topologicalSort } from './topologicalSort.js';
import { subBuffer } from '../../utils/subBuffer.js';

function getHashesCount(levelMask: number): number {
  let mask = levelMask & 7;
  let n = 0;
  for (let i = 0; i < 3; i++) {
    n += mask & 1;
    mask = mask >> 1;
  }
  return n + 1; // 1 repr + up to 3 higher hashes
}

function readCell(reader: BitReader, sizeBytes: number): { bits: BitString; refs: number[] } {
  // D1
  const d1 = reader.loadUint(8);
  const refsCount = d1 % 8;
  if (d1 & 8) {
    throw Error('Exotic cells are not supported');
  }

  // D2
  const d2 = reader.loadUint(8);
  const dataBytesize = Math.ceil(d2 / 2);
  const paddingAdded = !!(d2 % 2);

  const levelMask = d1 >> 5;
  const hasHashes = (d1 & 16) !== 0;
  const hashBytes = 32;

  const hashesSize = hasHashes ? getHashesCount(levelMask) * hashBytes : 0;
  const depthSize = hasHashes ? getHashesCount(levelMask) * 2 : 0;

  reader.skip(hashesSize * 8);
  reader.skip(depthSize * 8);

  let bits = emptyBits();
  if (dataBytesize > 0) {
    if (paddingAdded) {
      bits = reader.loadPaddedBits(dataBytesize * 8);
    } else {
      bits = reader.loadBits(dataBytesize * 8);
    }
  }

  const refs: number[] = [];
  for (let i = 0; i < refsCount; i++) {
    refs.push(reader.loadUint(sizeBytes * 8));
  }

  return { bits, refs };
}

function calcCellSize(cell: Cell, sizeBytes: number): number {
  return 2 /* D1+D2 */ + Math.ceil(cell.bits.length / 8) + cell.refs.length * sizeBytes;
}

type ParsedBoc = { size: number; cells: number; cellData: Buffer; root: number[] };

function parseBoc(src: Buffer): ParsedBoc {
  const reader = new BitReader(new BitString(src, 0, src.length * 8));
  const magic = reader.loadUint(32);
  if (magic === 0x68ff65f3 || magic === 0xacc3a728) {
    const size = reader.loadUint(8);
    const offBytes = reader.loadUint(8);
    const cells = reader.loadUint(size * 8);
    reader.loadUint(size * 8); // roots, must be 1
    reader.loadUint(size * 8); // absent
    const totalCellSize = reader.loadUint(offBytes * 8);
    reader.loadBuffer(cells * offBytes); // index
    const cellData = reader.loadBuffer(totalCellSize);
    if (magic === 0xacc3a728) {
      const crc32 = reader.loadBuffer(4);
      if (!crc32c(subBuffer(src, 0, src.length - 4)).equals(crc32)) {
        throw Error('Invalid CRC32C');
      }
    }
    return { size, cells, cellData, root: [0] };
  }
  if (magic === 0xb5ee9c72) {
    const hasIdx = reader.loadUint(1);
    const hasCrc32c = reader.loadUint(1);
    reader.loadUint(1); // has cache bits
    reader.loadUint(2); // flags, must be 0
    const size = reader.loadUint(3);
    const offBytes = reader.loadUint(8);
    const cells = reader.loadUint(size * 8);
    const roots = reader.loadUint(size * 8);
    reader.loadUint(size * 8); // absent
    const totalCellSize = reader.loadUint(offBytes * 8);
    const root: number[] = [];
    for (let i = 0; i < roots; i++) {
      root.push(reader.loadUint(size * 8));
    }
    if (hasIdx) {
      reader.loadBuffer(cells * offBytes);
    }
    const cellData = reader.loadBuffer(totalCellSize);
    if (hasCrc32c) {
      const crc32 = reader.loadBuffer(4);
      if (!crc32c(subBuffer(src, 0, src.length - 4)).equals(crc32)) {
        throw Error('Invalid CRC32C');
      }
    }
    return { size, cells, cellData, root };
  }
  throw Error('Invalid magic');
}

export function deserializeBoc(src: Buffer): Cell[] {
  const boc = parseBoc(src);
  const reader = new BitReader(new BitString(boc.cellData, 0, boc.cellData.length * 8));

  const cells: { bits: BitString; refs: number[]; result: Cell | null }[] = [];
  for (let i = 0; i < boc.cells; i++) {
    cells.push({ ...readCell(reader, boc.size), result: null });
  }

  // References always point forward, so build from the last cell back
  for (let i = cells.length - 1; i >= 0; i--) {
    const cell = cells[i];
    if (!cell || cell.result) {
      throw Error('Impossible');
    }
    const refs: Cell[] = [];
    for (const r of cell.refs) {
      const ref = cells[r]?.result;
      if (!ref) {
        throw Error('Invalid BOC file');
      }
      refs.push(ref);
    }
    cell.result = new Cell({ bits: cell.bits, refs });
  }

  return boc.root.map(index => {
    const root = cells[index]?.result;
    if (!root) {
      throw Error('Invalid BOC file');
    }
    return root;
  });
}

function writeCellToBuilder(cell: Cell, refs: number[], sizeBytes: number, to: BitBuilder): void {
  to.writeUint(getRefsDescriptor(cell.refs), 8);
  to.writeUint(getBitsDescriptor(cell.bits), 8);
  to.writeBuffer(bitsToPaddedBuffer(cell.bits));
  for (const r of refs) {
    to.writeUint(r, sizeBytes * 8);
  }
}

export function serializeBoc(root: Cell, opts: { idx: boolean; crc32: boolean }): Buffer {
  const allCells = topologicalSort(root);

  const cellsNum = allCells.length;
  const hasIdx = opts.idx;
  const hasCrc32c = opts.crc32;
  const hasCacheBits = false;
  const flags = 0;
  const sizeBytes = Math.max(Math.ceil(bitsForUint(cellsNum) / 8), 1);
  let totalCellSize = 0;
  const index: number[] = [];
  for (const c of allCells) {
    totalCellSize += calcCellSize(c.cell, sizeBytes);
    index.push(totalCellSize);
  }
  const offsetBytes = Math.max(Math.ceil(bitsForUint(totalCellSize) / 8), 1);
  const totalSize =
    (4 + // magic
      1 + // flags and s_bytes
      1 + // offset_bytes
      3 * sizeBytes + // cells_num, roots, complete
      offsetBytes + // full_size
      1 * sizeBytes + // root_idx
      (hasIdx ? cellsNum * offsetBytes : 0) +
      totalCellSize +
      (hasCrc32c ? 4 : 0)) *
    8;

  const builder = new BitBuilder(totalSize);
  builder.writeUint(0xb5ee9c72, 32); // Magic
  builder.writeBit(hasIdx);
  builder.writeBit(hasCrc32c);
  builder.writeBit(hasCacheBits);
  builder.writeUint(flags, 2);
  builder.writeUint(sizeBytes, 3);
  builder.writeUint(offsetBytes, 8);
  builder.writeUint(cellsNum, sizeBytes * 8);
  builder.writeUint(1, sizeBytes * 8); // Roots num
  builder.writeUint(0, sizeBytes * 8); // Absent num
  builder.writeUint(totalCellSize, offsetBytes * 8);
  builder.writeUint(0, sizeBytes * 8); // Root id == 0
  if (hasIdx) {
    for (const offset of index) {
      builder.writeUint(offset, offsetBytes * 8);
    }
  }
  for (const { cell, refs } of allCells) {
    writeCellToBuilder(cell, refs, sizeBytes, builder);
  }
  if (hasCrc32c) {
    builder.writeBuffer(crc32c(builder.buffer()));
  }

  const res = builder.buffer();
  if (res.length !== totalSize / 8) {
    throw Error('Internal error');
  }
  return res;
}
