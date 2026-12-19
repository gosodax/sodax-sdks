/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import { crc16 } from '../utils/crc16.js';
import { subBuffer } from '../utils/subBuffer.js';

const bounceable_tag = 0x11;
const non_bounceable_tag = 0x51;
const test_flag = 0x80;

function parseFriendlyAddress(src: string): {
  isTestOnly: boolean;
  isBounceable: boolean;
  workchain: number;
  hashPart: Buffer;
} {
  const data = Buffer.from(src, 'base64');

  // 1byte tag + 1byte workchain + 32 bytes hash + 2 byte crc
  if (data.length !== 36) {
    throw new Error('Unknown address type: byte length is not equal to 36');
  }

  // Prepare data
  const addr = subBuffer(data, 0, 34);
  const crc = subBuffer(data, 34, 36);
  const calcedCrc = crc16(addr);
  if (!(calcedCrc[0] === crc[0] && calcedCrc[1] === crc[1])) {
    throw new Error(`Invalid checksum: ${src}`);
  }

  // Parse tag
  let tag = addr[0] ?? 0;
  let isTestOnly = false;
  if (tag & test_flag) {
    isTestOnly = true;
    tag = tag ^ test_flag;
  }
  if (tag !== bounceable_tag && tag !== non_bounceable_tag) {
    throw new Error('Unknown address tag');
  }
  const isBounceable = tag === bounceable_tag;

  // Upstream reads 0xff as -1 and any other byte as an unsigned workchain
  const workchain = addr[1] === 0xff ? -1 : (addr[1] ?? 0);

  return { isTestOnly, isBounceable, workchain, hashPart: subBuffer(addr, 2, 34) };
}

/** A standard (`addr_std`) TON address: a workchain and a 32-byte account id. */
export class Address {
  static isAddress(src: unknown): src is Address {
    return src instanceof Address;
  }

  static isFriendly(source: string): boolean {
    return source.length === 48 && /^[A-Za-z0-9+/_-]+$/.test(source);
  }

  static isRaw(source: string): boolean {
    if (source.indexOf(':') === -1) {
      return false;
    }
    const [wc, hash] = source.split(':');
    if (wc === undefined || hash === undefined) {
      return false;
    }
    if (!Number.isInteger(Number.parseFloat(wc))) {
      return false;
    }
    if (!/[a-f0-9]+/.test(hash.toLowerCase())) {
      return false;
    }
    return hash.length === 64;
  }

  /** Parses either the friendly (base64) or the raw (`workchain:hex`) form. */
  static parse(source: string): Address {
    if (Address.isFriendly(source)) {
      return Address.parseFriendly(source).address;
    }
    if (Address.isRaw(source)) {
      return Address.parseRaw(source);
    }
    throw new Error(`Unknown address type: ${source}`);
  }

  static parseRaw(source: string): Address {
    const [wc = '', hash = ''] = source.split(':');
    return new Address(Number.parseInt(wc), Buffer.from(hash, 'hex'));
  }

  static parseFriendly(source: string): { isBounceable: boolean; isTestOnly: boolean; address: Address } {
    if (!Address.isFriendly(source)) {
      throw new Error('Unknown address type');
    }
    // Convert from url-friendly to true base64
    const r = parseFriendlyAddress(source.replace(/-/g, '+').replace(/_/g, '/'));
    return { isBounceable: r.isBounceable, isTestOnly: r.isTestOnly, address: new Address(r.workchain, r.hashPart) };
  }

  readonly workChain: number;
  readonly hash: Buffer;

  constructor(workChain: number, hash: Buffer) {
    if (hash.length !== 32) {
      throw new Error(`Invalid address hash length: ${hash.length}`);
    }
    this.workChain = workChain;
    this.hash = hash;
    Object.freeze(this);
  }

  toRawString(): string {
    return `${this.workChain}:${this.hash.toString('hex')}`;
  }

  equals(src: Address): boolean {
    if (src.workChain !== this.workChain) {
      return false;
    }
    return src.hash.equals(this.hash);
  }

  /** The friendly form; bounceable and URL-safe unless told otherwise. */
  toString(args?: { urlSafe?: boolean; bounceable?: boolean; testOnly?: boolean }): string {
    const urlSafe = args?.urlSafe ?? true;
    const testOnly = args?.testOnly ?? false;
    const bounceable = args?.bounceable ?? true;

    let tag = bounceable ? bounceable_tag : non_bounceable_tag;
    if (testOnly) {
      tag |= test_flag;
    }

    const addr = Buffer.alloc(34);
    addr[0] = tag;
    addr[1] = this.workChain;
    addr.set(this.hash, 2);
    const addressWithChecksum = Buffer.alloc(36);
    addressWithChecksum.set(addr);
    addressWithChecksum.set(crc16(addr), 34);

    const base64 = addressWithChecksum.toString('base64');
    return urlSafe ? base64.replace(/\+/g, '-').replace(/\//g, '_') : base64;
  }
}
