// Byte-identical to the NEAR contract / ingest encoders: any divergence breaks withdrawal signature recovery or
// deposit memo matching.
import { bytesToHex, concatBytes, hexToBytes, sha256, type Hex } from 'viem';
import { mpcRelayIdentityHash } from '../shared/utils/address-bytes.js';
import type { AddressCodec, Delivery } from './Delivery.js';
import { identityWord, noRecipientCheck } from './recipient.js';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * base58check (or 41-prefixed hex) → 41-prefixed hex. Strict: these bytes become MPC-relay recipients and withdraw
 * identities, so a typo that still decodes must throw rather than resolve to someone else's account.
 */
export function tronBase58ToHex(addr: string): string {
  const hex = addr.startsWith('0x') ? addr.slice(2) : addr;
  if (/^41[0-9a-fA-F]{40}$/.test(hex)) return hex;
  if (addr.startsWith('0x')) throw new Error(`invalid Tron hex address (expected 0x41 + 20 bytes): ${addr}`);

  let n = 0n;
  for (const c of addr) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error(`invalid base58 char in Tron address: ${addr}`);
    n = n * 58n + BigInt(i);
  }
  // 25 bytes with a leading 0x41 (no leading zero bytes), so the big-integer form is exactly 50 hex chars.
  const h = n.toString(16).padStart(50, '0');
  if (addr.startsWith('1') || h.length !== 50 || !h.startsWith('41')) {
    throw new Error(`invalid Tron address (expected 25 bytes with 0x41 version): ${addr}`);
  }
  const payload = h.slice(0, 42);
  const checksum = sha256(sha256(`0x${payload}`)).slice(2, 10);
  if (h.slice(42) !== checksum) throw new Error(`invalid Tron address checksum: ${addr}`);
  return payload;
}

/** Scheme-1 identity: the 20-byte address hash (0x41 dropped), used as withdraw `sender` and hub-wallet salt. */
export function tronIdentityBytes(base58Addr: string): Hex {
  return `0x${tronBase58ToHex(base58Addr).slice(2)}`;
}

/** Inverse of {@link tronIdentityBytes} / {@link tronBase58ToHex}; accepts 20-byte hash or 0x41-prefixed hex. */
export function tronHashToBase58(hashHex: string): string {
  let h = hashHex.replace(/^0x/, '').toLowerCase();
  if (h.length === 40) h = `41${h}`; // bare 20-byte hash → add the version byte
  if (!/^41[0-9a-f]{40}$/.test(h)) throw new Error(`invalid Tron address hex: ${hashHex}`);
  const payload = hexToBytes(`0x${h}`);
  const full = concatBytes([payload, sha256(sha256(payload, 'bytes'), 'bytes').subarray(0, 4)]);
  let n = BigInt(bytesToHex(full));
  let s = '';
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of full) {
    if (b === 0) s = `1${s}`;
    else break;
  }
  return s;
}

const address = {
  encode: tronIdentityBytes,
  decode: encoded => tronHashToBase58(mpcRelayIdentityHash(encoded, 'Tron')),
  encodeRecipient: (address, chainKey) => identityWord(tronIdentityBytes(address), chainKey),
  encodeToken: tronIdentityBytes,
} satisfies AddressCodec;

/** Floor over the caller's settlement timeout: confirmations, aggregation, the NEAR submit and the hub tx outlast it. */
export const TRON_SETTLEMENT_FLOOR_MS = 300_000;

/** Re-notify interval while waiting on a deposit or hub release — about two Tron blocks. `/notify` is idempotent. */
export const TRON_RENOTIFY_INTERVAL_MS = 6_000;

export const tronDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {
    tron: {
      settlementFloorMs: TRON_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: TRON_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'TRON'>;
