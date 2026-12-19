/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Builder } from '../boc/Builder.js';
import type { Cell } from '../boc/Cell.js';
import type { Maybe } from '../utils/maybe.js';

/** A contract's code and initial data. Upstream's `splitDepth`, `special` and `libraries` are always absent here. */
export type StateInit = {
  code?: Maybe<Cell>;
  data?: Maybe<Cell>;
};

export function storeStateInit(src: StateInit) {
  return (builder: Builder): void => {
    builder.storeBit(false); // split_depth: none
    builder.storeBit(false); // special: none
    builder.storeMaybeRef(src.code);
    builder.storeMaybeRef(src.data);
    builder.storeBit(false); // library: empty dictionary
  };
}
