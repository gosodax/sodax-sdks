// Byte-identical to the NEAR contract's decoders. The withdraw `sender` (AccountID = ripemd160(sha256(0xED-prefixed
// ed25519 key))) and the submitted `publicKey` differ; the contract derives the former from the latter.
import { bytesToHex, hexToBytes, sha256, type Hex } from 'viem';
import { mpcRelayIdentityHash } from '../shared/utils/address-bytes.js';
import type { AddressCodec } from './Delivery.js';
import { identityWord } from './recipient.js';

/** XRPL's base58 alphabet — deliberately NOT the Bitcoin/Tron ordering. */
const XRPL_ALPHABET = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';

const sha256d = (b: Uint8Array): Uint8Array => sha256(sha256(b, 'bytes'), 'bytes');

/** Classic `r...` address → 20-byte AccountID, with length, checksum and account type prefix verified. */
export function decodeAccountId(addr: string): Uint8Array {
  let n = 0n;
  for (const ch of addr) {
    const i = XRPL_ALPHABET.indexOf(ch);
    if (i < 0) throw new Error(`invalid XRPL address character: ${ch}`);
    n = n * 58n + BigInt(i);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  let lead = 0;
  for (const ch of addr) {
    if (ch === XRPL_ALPHABET[0]) lead++;
    else break;
  }
  const buf = hexToBytes(`0x${'00'.repeat(lead)}${hex}`);
  if (buf.length !== 25) throw new Error(`bad address length for ${addr}`);
  const body = buf.subarray(0, 21);
  const chk = buf.subarray(21);
  if (bytesToHex(sha256d(body).subarray(0, 4)) !== bytesToHex(chk)) {
    throw new Error(`bad checksum for ${addr}`);
  }
  // Only type prefix 0x00 is an account; another checksummed payload would decode to bytes no account controls.
  if (body[0] !== 0x00)
    throw new Error(`not an XRPL account address (type prefix 0x${body[0]?.toString(16)}): ${addr}`);
  return body.subarray(1);
}

export function encodeAccountId(accountId: Uint8Array): string {
  if (accountId.length !== 20) throw new Error(`AccountID must be 20 bytes, got ${accountId.length}`);
  const payload = Uint8Array.from([0x00, ...accountId]);
  const full = Uint8Array.from([...payload, ...sha256d(payload).subarray(0, 4)]);
  let n = BigInt(bytesToHex(full));
  let out = '';
  while (n > 0n) {
    out = XRPL_ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of full) {
    if (b !== 0) break;
    out = XRPL_ALPHABET[0] + out;
  }
  return out;
}

/** Scheme-3 identity: the 20-byte AccountID the NEAR contract compares `ripemd160(sha256(publicKey))` against. */
export function xrpIdentityBytes(classicAddress: string): Hex {
  return bytesToHex(decodeAccountId(classicAddress));
}

/** Inverse of {@link xrpIdentityBytes}: a 20-byte AccountID (0x-hex) back to its classic `r…` address. */
export function xrpHashToClassicAddress(encoded: string): string {
  const hex = encoded.replace(/^0x/, '');
  if (hex.length !== 40) throw new Error(`XRPL AccountID must be 20 bytes, got ${hex.length / 2}`);
  return encodeAccountId(hexToBytes(`0x${hex}`));
}

export const xrpAddress = {
  encode: xrpIdentityBytes,
  decode: encoded => xrpHashToClassicAddress(mpcRelayIdentityHash(encoded, 'XRP')),
  encodeRecipient: (address, chainKey) => identityWord(xrpIdentityBytes(address), chainKey),
  encodeToken: xrpIdentityBytes,
} satisfies AddressCodec;
