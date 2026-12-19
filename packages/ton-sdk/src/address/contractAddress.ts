/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { beginCell } from '../boc/Builder.js';
import { type StateInit, storeStateInit } from '../types/StateInit.js';
import { Address } from './Address.js';

/** A contract's address: the hash of its StateInit in `workchain`. */
export function contractAddress(workchain: number, init: StateInit): Address {
  const hash = beginCell().store(storeStateInit(init)).endCell().hash();
  return new Address(workchain, hash);
}
