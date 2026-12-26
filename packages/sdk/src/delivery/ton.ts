import { concatBytes, hexToBytes, numberToBytes, sha256, type Hex } from 'viem';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

/** wallet-v4R2's default subwallet id for workchain 0 (matches the NEAR bridge and `WalletContractV4`). */
const TON_SUBWALLET_ID = 698983191;

/** Representation hash and depth of the wallet-v4R2 code cell: all of the code that enters the account id. */
const WALLET_V4R2_CODE_HASH: Hex = '0xfeb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0';
const WALLET_V4R2_CODE_DEPTH = 7;

/** The 32-byte ed25519 pubkey (lowercase `0x` hex): a TON address is `hash(StateInit)` and not invertible. */
export function tonIdentityBytes(publicKey: string): Hex {
  const hex = publicKey.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`[tonIdentityBytes] expected a 32-byte hex ed25519 public key, got "${publicKey}"`);
  }
  return `0x${hex.toLowerCase()}`;
}

/** Account id of the v4R2 StateInit; another wallet version (e.g. W5) has a different address for the same key. */
export function tonWalletHash(publicKey: string): Hex {
  // Data cell: its two descriptor bytes, then sequence number 0, subwallet id, public key and a zero bit for no plugins.
  const data = concatBytes([
    Uint8Array.of(0, 81, 0, 0, 0, 0),
    numberToBytes(TON_SUBWALLET_ID, { size: 4 }),
    hexToBytes(tonIdentityBytes(publicKey)),
    Uint8Array.of(0x40),
  ]);
  // StateInit cell: two descriptor bytes, 5 bits of data, then the depth and the hash of its code and data cells.
  return sha256(
    concatBytes([
      Uint8Array.of(2, 1, 0x34, 0, WALLET_V4R2_CODE_DEPTH, 0, 0),
      hexToBytes(WALLET_V4R2_CODE_HASH),
      sha256(data, 'bytes'),
    ]),
  );
}

const address = {
  encode: tonIdentityBytes,
  decode: tonIdentityBytes,
  encodeRecipient: tonWalletHash,
  encodeToken: tonIdentityBytes,
} satisfies AddressCodec;

/** Floor over the caller's settlement timeout: the relay still has to attest, submit to NEAR and mint on the hub. */
export const TON_SETTLEMENT_FLOOR_MS = 300_000;

/** Relay re-notify interval while waiting for a deposit — roughly one TON block. */
export const TON_RENOTIFY_INTERVAL_MS = 6_000;

export const tonDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {
    ton: {
      settlementFloorMs: TON_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: TON_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'TON'>;
