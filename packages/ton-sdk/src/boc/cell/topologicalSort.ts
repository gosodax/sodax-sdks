/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Cell } from '../Cell.js';

/** Unique cells of the tree under `src`, parents before children, each with its references' indexes. */
export function topologicalSort(src: Cell): { cell: Cell; refs: number[] }[] {
  let pending: Cell[] = [src];
  const allCells = new Map<string, { cell: Cell; refs: string[] }>();
  const notPermCells = new Set<string>();
  const sorted: string[] = [];
  while (pending.length > 0) {
    const cells = [...pending];
    pending = [];
    for (const cell of cells) {
      const hash = cell.hash().toString('hex');
      if (allCells.has(hash)) {
        continue;
      }
      notPermCells.add(hash);
      allCells.set(hash, { cell, refs: cell.refs.map(v => v.hash().toString('hex')) });
      for (const r of cell.refs) {
        pending.push(r);
      }
    }
  }

  const tempMark = new Set<string>();
  function visit(hash: string): void {
    if (!notPermCells.has(hash)) {
      return;
    }
    if (tempMark.has(hash)) {
      throw Error('Not a DAG');
    }
    tempMark.add(hash);
    const refs = allCells.get(hash)?.refs ?? [];
    for (let ci = refs.length - 1; ci >= 0; ci--) {
      const ref = refs[ci];
      if (ref !== undefined) visit(ref);
    }
    sorted.push(hash);
    tempMark.delete(hash);
    notPermCells.delete(hash);
  }
  while (notPermCells.size > 0) {
    const [id] = notPermCells;
    if (id === undefined) break;
    visit(id);
  }

  const indexes = new Map<string, number>();
  for (const [i, hash] of sorted.entries()) {
    indexes.set(hash, sorted.length - i - 1);
  }

  const indexOf = (hash: string): number => {
    const index = indexes.get(hash);
    if (index === undefined) throw Error('Internal error');
    return index;
  };
  const result: { cell: Cell; refs: number[] }[] = [];
  for (const hash of [...sorted].reverse()) {
    const ent = allCells.get(hash);
    if (!ent) throw Error('Internal error');
    result.push({ cell: ent.cell, refs: ent.refs.map(indexOf) });
  }
  return result;
}
