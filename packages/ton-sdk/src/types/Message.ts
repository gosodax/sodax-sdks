/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Address } from '../address/Address.js';
import { beginCell, type Builder } from '../boc/Builder.js';
import { Cell } from '../boc/Cell.js';
import type { Maybe } from '../utils/maybe.js';
import { type StateInit, storeStateInit } from './StateInit.js';

/** The upstream `SendMode` flags SODAX sends with; a plain object, because an enum compiles to code that runs on load. */
export const SendMode = {
  PAY_GAS_SEPARATELY: 1,
  IGNORE_ERRORS: 2,
  NONE: 0,
};

/** `int_msg_info$0` as a wallet sends it: no extra currencies, so `value` is TON only. */
type InternalMessageInfo = {
  type: 'internal';
  ihrDisabled: boolean;
  bounce: boolean;
  bounced: boolean;
  src?: Maybe<Address>;
  dest: Address;
  value: bigint;
  ihrFee: bigint;
  forwardFee: bigint;
  createdLt: bigint;
  createdAt: number;
};

/** `ext_in_msg_info$10` with no source address. */
type ExternalInMessageInfo = {
  type: 'external-in';
  dest: Address;
  importFee: bigint;
};

/** An outgoing internal message, as a wallet's transfer carries it (upstream `MessageRelaxed`). */
export type MessageRelaxed = { info: InternalMessageInfo; init?: Maybe<StateInit>; body: Cell };

/** An inbound external message, as sent to a wallet (upstream `Message`). */
type ExternalMessage = { info: ExternalInMessageInfo; init?: Maybe<StateInit>; body: Cell };

function resolveAddress(to: Address | string): Address {
  if (typeof to === 'string') {
    return Address.parse(to);
  }
  if (Address.isAddress(to)) {
    return to;
  }
  throw new Error(`Invalid address ${to}`);
}

/** An internal message for a wallet transfer. */
export function internal(src: {
  to: Address | string;
  value: bigint;
  bounce?: Maybe<boolean>;
  init?: Maybe<StateInit>;
  body?: Maybe<Cell>;
}): MessageRelaxed {
  return {
    info: {
      type: 'internal',
      dest: resolveAddress(src.to),
      value: src.value,
      bounce: src.bounce ?? true,
      ihrDisabled: true,
      bounced: false,
      ihrFee: 0n,
      forwardFee: 0n,
      createdAt: 0,
      createdLt: 0n,
    },
    init: src.init ?? undefined,
    body: src.body ?? new Cell(),
  };
}

/** An external message delivering `body` (and `init`, to deploy) to `to`. */
export function external(src: { to: Address | string; init?: Maybe<StateInit>; body?: Maybe<Cell> }): ExternalMessage {
  return {
    info: { type: 'external-in', dest: resolveAddress(src.to), importFee: 0n },
    init: src.init ?? undefined,
    body: src.body || new Cell(),
  };
}

function storeInternalMessageInfo(source: InternalMessageInfo) {
  return (builder: Builder): void => {
    builder.storeBit(0);
    builder.storeBit(source.ihrDisabled);
    builder.storeBit(source.bounce);
    builder.storeBit(source.bounced);
    builder.storeAddress(source.src);
    builder.storeAddress(source.dest);
    builder.storeCoins(source.value);
    builder.storeBit(0); // extra currencies: empty dictionary
    builder.storeCoins(source.ihrFee);
    builder.storeCoins(source.forwardFee);
    builder.storeUint(source.createdLt, 64);
    builder.storeUint(source.createdAt, 32);
  };
}

function storeExternalInMessageInfo(source: ExternalInMessageInfo) {
  return (builder: Builder): void => {
    builder.storeBit(1);
    builder.storeBit(0);
    builder.storeAddress(null); // src: addr_none
    builder.storeAddress(source.dest);
    builder.storeCoins(source.importFee);
  };
}

/** Appends the bits and references of `cell` (upstream `storeSlice` and `storeBuilder`). */
export function storeInline(builder: Builder, cell: Cell): void {
  for (let i = 0; i < cell.bits.length; i++) {
    builder.storeBit(cell.bits.at(i));
  }
  for (const ref of cell.refs) {
    builder.storeRef(ref);
  }
}

function storeBodyInline(builder: Builder, body: Cell): void {
  builder.storeBit(false);
  storeInline(builder, body);
}

export function storeMessageRelaxed(message: MessageRelaxed) {
  return (builder: Builder): void => {
    builder.store(storeInternalMessageInfo(message.info));

    // State init
    if (message.init) {
      builder.storeBit(true);
      const initCell = beginCell().store(storeStateInit(message.init));
      if (builder.availableBits - 2 >= initCell.bits) {
        builder.storeBit(false);
        storeInline(builder, initCell.endCell());
      } else {
        builder.storeBit(true);
        builder.storeRef(initCell);
      }
    } else {
      builder.storeBit(false);
    }

    // Body: inline when it fits, otherwise in a reference
    if (builder.availableBits - 1 >= message.body.bits.length && builder.refs + message.body.refs.length <= 4) {
      storeBodyInline(builder, message.body);
    } else {
      builder.storeBit(true);
      builder.storeRef(message.body);
    }
  };
}

export function storeMessage(message: ExternalMessage) {
  return (builder: Builder): void => {
    builder.store(storeExternalInMessageInfo(message.info));

    // State init
    if (message.init) {
      builder.storeBit(true);
      const initCell = beginCell().store(storeStateInit(message.init));
      const needRef = builder.availableBits - 2 < initCell.bits + message.body.bits.length;
      if (needRef) {
        builder.storeBit(true);
        builder.storeRef(initCell);
      } else {
        builder.storeBit(false);
        storeInline(builder, initCell.endCell());
      }
    } else {
      builder.storeBit(false);
    }

    // Body
    const needRef = builder.availableBits - 1 < message.body.bits.length || builder.refs + message.body.refs.length > 4;
    if (needRef) {
      builder.storeBit(true);
      builder.storeRef(message.body);
    } else {
      storeBodyInline(builder, message.body);
    }
  };
}
