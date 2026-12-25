// Bitcoin over the MPC relay (relay id 322): withdraw-auth signatures, mirroring the
// relay's verifier so a signature is refused here, with a reason, before it is submitted.
import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha256';
import { hash160, hash256, recoverPublicKey, verifyEcdsa, verifySchnorr } from '@sodax/bitcoin-sdk';
import { base64 } from '@scure/base';
import type { Transaction } from 'bitcoinjs-lib';
import { bytesToHex, hexToBytes, type Hex } from 'viem';
import { p2pkhScript } from '../../delivery/bitcoin.js';

const SIGHASH_DEFAULT = 0x00;
const SIGHASH_ALL = 0x01;

/** The text a wallet signs for a withdrawal: ASCII `0x` + lowercase hex of the message hash. */
export function bitcoinSignText(messageHash: Hex): string {
  return messageHash.toLowerCase();
}

const COMPACT_SIGNATURE_BYTES = 65;
const MAX_WITNESS_BYTES = 256;
const BIP322_SIMPLE_PREFIX = 'smp';

/** BIP-137 headers the relay accepts: compressed P2PKH (31-34) and native SegWit (39-42). */
const isCompactHeader = (b: number): boolean => (b >= 31 && b <= 34) || (b >= 39 && b <= 42);

/** Same limits as the contract's witness parser: single-byte lengths, no trailing bytes, at most 256 bytes. */
function parseWitness(raw: Uint8Array): Uint8Array[] | undefined {
  const count = raw[0];
  if (raw.length > MAX_WITNESS_BYTES || count === undefined || count === 0 || count >= 0xfd) return undefined;
  const items: Uint8Array[] = [];
  let at = 1;
  for (let i = 0; i < count; i++) {
    const len = raw[at];
    if (len === undefined || len >= 0xfd || at + 1 + len > raw.length) return undefined;
    items.push(raw.subarray(at + 1, at + 1 + len));
    at += 1 + len;
  }
  return at === raw.length ? items : undefined;
}

export type BitcoinSignature = { scheme: 8 | 9; signature: Hex };

/**
 * Scheme from a wallet's base64 signature: a 65-byte BIP-137 signature gives 8, a BIP-322 witness stack 9; an `smp`
 * prefix declares a witness. Mirrors the relay's own normalization.
 */
export function normalizeBitcoinSignature(walletSignature: string): BitcoinSignature {
  const declaredWitness = walletSignature.startsWith(BIP322_SIMPLE_PREFIX);
  const encoded = declaredWitness ? walletSignature.slice(BIP322_SIMPLE_PREFIX.length) : walletSignature;
  let raw: Uint8Array;
  try {
    raw = base64.decode(encoded);
  } catch (error) {
    throw new Error(`[bitcoin] wallet signature of ${walletSignature.length} characters is not base64`, {
      cause: error,
    });
  }
  const first = raw[0];
  if (!declaredWitness && raw.length === COMPACT_SIGNATURE_BYTES && first !== undefined && isCompactHeader(first)) {
    return { scheme: 8, signature: bytesToHex(raw) };
  }
  if (parseWitness(raw)) return { scheme: 9, signature: bytesToHex(raw) };
  throw new Error(
    `[bitcoin] wallet signature of ${raw.length} bytes is neither a 65-byte BIP-137 signature nor a BIP-322 witness`,
  );
}

const equal = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** `dSHA256(varint(len) ‖ "Bitcoin Signed Message:\n" ‖ varint(len) ‖ text)`; withdraw texts are well under 253 bytes. */
function signedMessageDigest(text: string): Uint8Array {
  const magic = new TextEncoder().encode('Bitcoin Signed Message:\n');
  const msg = new TextEncoder().encode(text);
  if (msg.length >= 0xfd) throw new Error(`[bitcoin] signed message of ${msg.length} bytes is too long`);
  return hash256(Buffer.from([magic.length, ...magic, msg.length, ...msg]));
}

/** BIP-322 `to_sign`, spending a `to_spend` whose output pays `challenge`. */
async function bip322ToSign(text: string, challenge: Uint8Array): Promise<Transaction> {
  const { Transaction } = await import('bitcoinjs-lib');
  const tag = sha256(new TextEncoder().encode('BIP0322-signed-message'));
  const msgHash = Buffer.from(sha256(Uint8Array.from([...tag, ...tag, ...new TextEncoder().encode(text)])));
  const toSpend = new Transaction();
  toSpend.version = 0;
  toSpend.addInput(Buffer.alloc(32), 0xffffffff, 0, Buffer.concat([Buffer.from([0x00, 0x20]), msgHash]));
  toSpend.addOutput(Buffer.from(challenge), 0);
  const toSign = new Transaction();
  toSign.version = 0;
  toSign.addInput(toSpend.getHash(), 0, 0);
  toSign.addOutput(Buffer.from([0x6a]), 0);
  return toSign;
}

async function verifyBip322P2wpkh(text: string, sender: Uint8Array, items: Uint8Array[]): Promise<void> {
  const [derSig, pubkey] = items;
  if (items.length !== 2 || !derSig || !pubkey) throw new Error('BIP-322 P2WPKH witness needs 2 items');
  if (pubkey.length !== 33) throw new Error('BIP-322 P2WPKH pubkey must be compressed');
  if (!equal(hash160(pubkey), sender)) throw new Error('BIP-322 key hash does not match sender');
  const { script } = await import('bitcoinjs-lib');
  const decoded = script.signature.decode(Buffer.from(derSig));
  if (decoded.hashType !== SIGHASH_ALL) throw new Error('BIP-322 P2WPKH sighash must be SIGHASH_ALL');
  const challenge = Uint8Array.from([0x00, 0x14, ...sender]);
  const scriptCode = Buffer.from(p2pkhScript(sender));
  const digest = (await bip322ToSign(text, challenge)).hashForWitnessV0(0, scriptCode, 0, SIGHASH_ALL);
  if (!verifyEcdsa(digest, pubkey, decoded.signature)) throw new Error('BIP-322 P2WPKH signature does not verify');
}

async function verifyBip322P2tr(text: string, outputKey: Uint8Array, items: Uint8Array[]): Promise<void> {
  const [sig] = items;
  if (items.length !== 1 || !sig) throw new Error('BIP-322 P2TR key-path witness needs 1 item');
  if (sig.length !== 64 && !(sig.length === 65 && sig[64] === SIGHASH_ALL)) {
    throw new Error('BIP-322 P2TR signature must be 64 bytes, or 65 with SIGHASH_ALL');
  }
  const hashType = sig.length === 65 ? SIGHASH_ALL : SIGHASH_DEFAULT;
  const challenge = Uint8Array.from([0x51, 0x20, ...outputKey]);
  const digest = (await bip322ToSign(text, challenge)).hashForWitnessV1(0, [Buffer.from(challenge)], [0], hashType);
  if (!verifySchnorr(digest, outputKey, sig.subarray(0, 64))) {
    throw new Error('BIP-322 P2TR signature does not verify');
  }
}

function verifyBip137(text: string, sender: Uint8Array, sig: Uint8Array): void {
  if (sender.length !== 20) throw new Error('a BIP-137 signature proves a 20-byte key hash; Taproot needs BIP-322');
  const header = sig[0];
  if (sig.length !== COMPACT_SIGNATURE_BYTES || header === undefined || !isCompactHeader(header)) {
    throw new Error('BIP-137 signature must be 65 bytes with a compressed P2PKH or SegWit header');
  }
  const pubkey = recoverPublicKey(signedMessageDigest(text), sig.subarray(1), (header - 27) & 3);
  if (!equal(hash160(pubkey), sender)) throw new Error('BIP-137 key hash does not match sender');
}

/** Verifies a normalized withdraw-auth signature over `text` for `sender` (identity bytes); throws with the reason. */
export async function verifyBitcoinSignature(text: string, sender: Hex, signature: BitcoinSignature): Promise<void> {
  const senderBytes = hexToBytes(sender);
  const raw = hexToBytes(signature.signature);
  try {
    if (signature.scheme === 8) {
      verifyBip137(text, senderBytes, raw);
      return;
    }
    const items = parseWitness(raw);
    if (!items) throw new Error('BIP-322 witness is malformed');
    if (senderBytes.length === 20) await verifyBip322P2wpkh(text, senderBytes, items);
    else if (senderBytes.length === 32) await verifyBip322P2tr(text, senderBytes, items);
    else throw new Error(`sender must be 20 or 32 bytes, got ${senderBytes.length}`);
  } catch (error) {
    throw new Error(
      `[bitcoin] wallet signature (scheme ${signature.scheme}) does not authorise ${sender}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}
