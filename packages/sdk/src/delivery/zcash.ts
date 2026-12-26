import { bytesToHex, hexToBytes, sha256, type Hex } from 'viem';
import { mpcRelayIdentityHash } from '../shared/utils/address-bytes.js';
import type { AddressCodec, Delivery } from './Delivery.js';
import { identityWord, noRecipientCheck } from './recipient.js';

/** P2PKH version prefix of a mainnet transparent `t1…` address. */
export const ZCASH_MAINNET_P2PKH_PREFIX = '1cb8';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const sha256d = (bytes: Uint8Array): Uint8Array => sha256(sha256(bytes, 'bytes'), 'bytes');

function base58CheckDecode(value: string): Uint8Array {
  let n = 0n;
  for (const char of value) {
    const digit = B58.indexOf(char);
    if (digit < 0) throw new Error(`[zcash] invalid base58 character '${char}' in ${value}`);
    n = n * 58n + BigInt(digit);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const leadingZeros = value.match(/^1*/)?.[0].length ?? 0;
  const full = new Uint8Array([...new Uint8Array(leadingZeros), ...hexToBytes(`0x${hex}`)]);
  const body = full.subarray(0, full.length - 4);
  const checksum = sha256d(body).subarray(0, 4);
  if (bytesToHex(checksum) !== bytesToHex(full.subarray(full.length - 4))) {
    throw new Error(`[zcash] bad address checksum: ${value}`);
  }
  return body;
}

function base58CheckEncode(body: Uint8Array): string {
  const full = new Uint8Array([...body, ...sha256d(body).subarray(0, 4)]);
  let n = BigInt(bytesToHex(full));
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const byte of full) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

/** The hash160 a mainnet `t1…` address encodes (withdraw identity and hub-wallet key); refuses non-mainnet/non-P2PKH. */
export function zcashIdentityBytes(address: string): Hex {
  const body = base58CheckDecode(address);
  const prefix = bytesToHex(body.subarray(0, 2)).slice(2);
  if (body.length !== 22 || prefix !== ZCASH_MAINNET_P2PKH_PREFIX) {
    throw new Error(`[zcashIdentityBytes] ${address} is not a mainnet transparent P2PKH (t1…) address`);
  }
  return bytesToHex(body.subarray(2));
}

/** Inverse of {@link zcashIdentityBytes}. */
export function zcashHashToAddress(hash160: string): string {
  const hash = hexToBytes(`0x${hash160.replace(/^0x/, '')}`);
  if (hash.length !== 20) throw new Error(`[zcashHashToAddress] expected 20 bytes, got ${hash.length}`);
  return base58CheckEncode(new Uint8Array([...hexToBytes(`0x${ZCASH_MAINNET_P2PKH_PREFIX}`), ...hash]));
}

const address = {
  encode: zcashIdentityBytes,
  decode: encoded => zcashHashToAddress(mpcRelayIdentityHash(encoded, 'Zcash')),
  encodeRecipient: (address, chainKey) => identityWord(zcashIdentityBytes(address), chainKey),
  encodeToken: zcashIdentityBytes,
} satisfies AddressCodec;

/** Floor over the caller's settlement timeout: a block takes ~75 s, then the relay attests, submits to NEAR, mints and sweeps. */
export const ZCASH_SETTLEMENT_FLOOR_MS = 900_000;

/** Relay re-notify interval while waiting for a deposit — well under one Zcash block. */
export const ZCASH_RENOTIFY_INTERVAL_MS = 30_000;

export const zcashDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {
    zcash: {
      settlementFloorMs: ZCASH_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: ZCASH_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'ZCASH'>;
