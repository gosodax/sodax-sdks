// Bitcoin over the MPC relay (relay id 322): identities, recipient scripts and withdraw-auth signatures, mirroring the
// relay's verifier so a signature is refused here, with a reason, before it is submitted.
import * as ecc from '@bitcoinerlab/secp256k1';
import { address as btcAddress, crypto as btcCrypto, initEccLib, networks, script, Transaction } from 'bitcoinjs-lib';
import { base64 } from '@scure/base';
import { isBitcoinMpcChainKey, type SpokeChainKey } from '@sodax/types';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, type Hex } from 'viem';

initEccLib(ecc);

const NETWORK = networks.bitcoin;

/** Sender address types the relay binds a hub wallet to. P2SH and P2WSH carry no single key, so they cannot own one. */
export type BitcoinMpcAddressKind = 'p2pkh' | 'p2wpkh' | 'p2tr';

export type ParsedBitcoinMpcAddress = {
  kind: BitcoinMpcAddressKind;
  /** The scriptPubKey the address pays. */
  script: Uint8Array;
  /** Hub-wallet and withdraw-auth identity: hash160 for P2PKH/P2WPKH (shared by a key's `1…` and `bc1q…`), the
   * 32-byte output key for Taproot. */
  identity: Uint8Array;
};

type StandardScript = { kind: BitcoinMpcAddressKind | 'p2sh' | 'p2wsh'; hash: Uint8Array };

/** The five standard output templates, with the key or script hash each one carries. */
function matchStandardScript(s: Uint8Array): StandardScript | undefined {
  if (s.length === 25 && s[0] === 0x76 && s[1] === 0xa9 && s[2] === 0x14 && s[23] === 0x88 && s[24] === 0xac) {
    return { kind: 'p2pkh', hash: s.slice(3, 23) };
  }
  if (s.length === 23 && s[0] === 0xa9 && s[1] === 0x14 && s[22] === 0x87)
    return { kind: 'p2sh', hash: s.slice(2, 22) };
  if (s.length === 22 && s[0] === 0x00 && s[1] === 0x14) return { kind: 'p2wpkh', hash: s.slice(2) };
  if (s.length === 34 && s[0] === 0x00 && s[1] === 0x20) return { kind: 'p2wsh', hash: s.slice(2) };
  if (s.length === 34 && s[0] === 0x51 && s[1] === 0x20) return { kind: 'p2tr', hash: s.slice(2) };
  return undefined;
}

function mainnetOutputScript(address: string): Uint8Array {
  try {
    return btcAddress.toOutputScript(address, NETWORK);
  } catch (error) {
    throw new Error(`[bitcoin-mpc] ${address} is not a Bitcoin mainnet address`, { cause: error });
  }
}

/** True for a mainnet address that can receive but never pay (`3…`, P2WSH). Throws when it is not a mainnet address. */
export function isReceiveOnlyBitcoinMpcAddress(address: string): boolean {
  const kind = matchStandardScript(mainnetOutputScript(address))?.kind;
  return kind === 'p2sh' || kind === 'p2wsh';
}

/**
 * False for a Bitcoin address that can receive but never pay (`3…`, P2WSH) or is not a mainnet address. True on every
 * other chain. The balance of such an address reads `0n`, so hide it and ask for another address.
 */
export function canPayFrom(chainKey: SpokeChainKey, address: string): boolean {
  if (!isBitcoinMpcChainKey(chainKey)) return true;
  try {
    return !isReceiveOnlyBitcoinMpcAddress(address);
  } catch {
    return false;
  }
}

/** Shortest deadline (seconds) a swap from MPC Bitcoin may have: its deposit waits for a block before the intent exists. */
export const BITCOIN_MPC_MIN_DEADLINE_SECONDS = 3_600;
/** Slack for a hub block timestamp (what `getSwapDeadline` counts from) trailing the local clock. */
const DEADLINE_CLOCK_SKEW_SECONDS = 300;

/** Too close to the swap's deadline (unix seconds) to send BTC: the deposit could arrive after the swap expired. */
export function isTooLateToSendBitcoin(deadline: bigint | number): boolean {
  return Number(deadline) < Date.now() / 1000 + BITCOIN_MPC_MIN_DEADLINE_SECONDS - DEADLINE_CLOCK_SKEW_SECONDS;
}

/** The owner a scriptPubKey pays, or `undefined` when no single key owns it. */
function ownerOf(outputScript: Uint8Array): ParsedBitcoinMpcAddress | undefined {
  const standard = matchStandardScript(outputScript);
  if (!standard || standard.kind === 'p2sh' || standard.kind === 'p2wsh') return undefined;
  return { kind: standard.kind, script: outputScript, identity: standard.hash };
}

/** Parses a mainnet sender address; throws for P2SH, P2WSH, other networks and malformed input. */
export function parseBitcoinMpcAddress(address: string): ParsedBitcoinMpcAddress {
  const owner = ownerOf(mainnetOutputScript(address));
  if (!owner) {
    throw new Error(
      `[bitcoin-mpc] ${address} cannot own MPC Bitcoin funds: use a legacy 1…, native SegWit bc1q… or Taproot bc1p… address`,
    );
  }
  return owner;
}

/** The sender behind the scriptPubKey of a coin; throws like {@link parseBitcoinMpcAddress}. */
export function parseBitcoinMpcOwnerScript(outputScript: Uint8Array): ParsedBitcoinMpcAddress {
  const owner = ownerOf(outputScript);
  if (!owner) throw new Error('[bitcoin-mpc] a coin of this payment is not owned by a single key');
  return owner;
}

export function bitcoinMpcIdentityBytes(address: string): Hex {
  return bytesToHex(parseBitcoinMpcAddress(address).identity);
}

/** Mirrors the bridge contract's `assert_standard_recipient`: the five standard templates with a non-zero hash. */
export function isStandardBitcoinRecipientScript(s: Uint8Array): boolean {
  return matchStandardScript(s)?.hash.some(x => x !== 0) ?? false;
}

/** The scriptPubKey a release pays (`AssetManager.transfer` `to`); any standard mainnet address may receive. */
export function bitcoinMpcRecipientBytes(address: string): Hex {
  let outputScript: Uint8Array;
  try {
    outputScript = btcAddress.toOutputScript(address, NETWORK);
  } catch (error) {
    throw new Error(`[bitcoin-mpc] invalid Bitcoin mainnet recipient: ${address}`, { cause: error });
  }
  if (!isStandardBitcoinRecipientScript(outputScript)) {
    throw new Error(`[bitcoin-mpc] ${address} is not a standard recipient the relay can pay`);
  }
  return bytesToHex(outputScript);
}

/** Inverse of {@link bitcoinMpcRecipientBytes}. */
export function bitcoinMpcAddressFromRecipientBytes(encoded: Hex): string {
  const s = hexToBytes(encoded);
  if (!isStandardBitcoinRecipientScript(s))
    throw new Error(`[bitcoin-mpc] ${encoded} is not a standard recipient script`);
  return btcAddress.fromOutputScript(Buffer.from(s), NETWORK);
}

/** The text a wallet signs for a withdrawal: ASCII `0x` + lowercase hex of the message hash. */
export function bitcoinMpcSignText(messageHash: Hex): string {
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

export type BitcoinMpcSignature = { scheme: 8 | 9; signature: Hex };

/**
 * Scheme from a wallet's base64 signature: a 65-byte BIP-137 signature gives 8, a BIP-322 witness stack 9; an `smp`
 * prefix declares a witness. Mirrors the relay's own normalization.
 */
export function normalizeBitcoinMpcSignature(walletSignature: string): BitcoinMpcSignature {
  const declaredWitness = walletSignature.startsWith(BIP322_SIMPLE_PREFIX);
  const encoded = declaredWitness ? walletSignature.slice(BIP322_SIMPLE_PREFIX.length) : walletSignature;
  let raw: Uint8Array;
  try {
    raw = base64.decode(encoded);
  } catch (error) {
    throw new Error(`[bitcoin-mpc] wallet signature of ${walletSignature.length} characters is not base64`, {
      cause: error,
    });
  }
  const first = raw[0];
  if (!declaredWitness && raw.length === COMPACT_SIGNATURE_BYTES && first !== undefined && isCompactHeader(first)) {
    return { scheme: 8, signature: bytesToHex(raw) };
  }
  if (parseWitness(raw)) return { scheme: 9, signature: bytesToHex(raw) };
  throw new Error(
    `[bitcoin-mpc] wallet signature of ${raw.length} bytes is neither a 65-byte BIP-137 signature nor a BIP-322 witness`,
  );
}

const hash160 = (b: Uint8Array): Uint8Array => btcCrypto.hash160(Buffer.from(b));
const equal = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** `dSHA256(varint(len) ‖ "Bitcoin Signed Message:\n" ‖ varint(len) ‖ text)`; withdraw texts are well under 253 bytes. */
function signedMessageDigest(text: string): Uint8Array {
  const magic = new TextEncoder().encode('Bitcoin Signed Message:\n');
  const msg = new TextEncoder().encode(text);
  if (msg.length >= 0xfd) throw new Error(`[bitcoin-mpc] signed message of ${msg.length} bytes is too long`);
  return btcCrypto.hash256(Buffer.from([magic.length, ...magic, msg.length, ...msg]));
}

/** BIP-322 `to_sign`, spending a `to_spend` whose output pays `challenge`. */
function bip322ToSign(text: string, challenge: Uint8Array): Transaction {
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

function verifyBip322P2wpkh(text: string, sender: Uint8Array, items: Uint8Array[]): void {
  const [derSig, pubkey] = items;
  if (items.length !== 2 || !derSig || !pubkey) throw new Error('BIP-322 P2WPKH witness needs 2 items');
  if (pubkey.length !== 33) throw new Error('BIP-322 P2WPKH pubkey must be compressed');
  if (!equal(hash160(pubkey), sender)) throw new Error('BIP-322 key hash does not match sender');
  const decoded = script.signature.decode(Buffer.from(derSig));
  if (decoded.hashType !== Transaction.SIGHASH_ALL) throw new Error('BIP-322 P2WPKH sighash must be SIGHASH_ALL');
  const challenge = Uint8Array.from([0x00, 0x14, ...sender]);
  const scriptCode = Buffer.from([0x76, 0xa9, 0x14, ...sender, 0x88, 0xac]);
  const digest = bip322ToSign(text, challenge).hashForWitnessV0(0, scriptCode, 0, Transaction.SIGHASH_ALL);
  if (!ecc.verify(digest, pubkey, decoded.signature, true)) throw new Error('BIP-322 P2WPKH signature does not verify');
}

function verifyBip322P2tr(text: string, outputKey: Uint8Array, items: Uint8Array[]): void {
  const [sig] = items;
  if (items.length !== 1 || !sig) throw new Error('BIP-322 P2TR key-path witness needs 1 item');
  if (sig.length !== 64 && !(sig.length === 65 && sig[64] === Transaction.SIGHASH_ALL)) {
    throw new Error('BIP-322 P2TR signature must be 64 bytes, or 65 with SIGHASH_ALL');
  }
  const hashType = sig.length === 65 ? Transaction.SIGHASH_ALL : Transaction.SIGHASH_DEFAULT;
  const challenge = Uint8Array.from([0x51, 0x20, ...outputKey]);
  const digest = bip322ToSign(text, challenge).hashForWitnessV1(0, [Buffer.from(challenge)], [0], hashType);
  if (!ecc.verifySchnorr(digest, outputKey, sig.subarray(0, 64))) {
    throw new Error('BIP-322 P2TR signature does not verify');
  }
}

function verifyBip137(text: string, sender: Uint8Array, sig: Uint8Array): void {
  if (sender.length !== 20) throw new Error('a BIP-137 signature proves a 20-byte key hash; Taproot needs BIP-322');
  const header = sig[0];
  if (sig.length !== COMPACT_SIGNATURE_BYTES || header === undefined || !isCompactHeader(header)) {
    throw new Error('BIP-137 signature must be 65 bytes with a compressed P2PKH or SegWit header');
  }
  const recid = ((header - 27) & 3) as 0 | 1 | 2 | 3;
  const pubkey = ecc.recover(signedMessageDigest(text), sig.subarray(1), recid, true);
  if (!pubkey || !equal(hash160(pubkey), sender)) throw new Error('BIP-137 key hash does not match sender');
}

/** Verifies a normalized withdraw-auth signature over `text` for `sender` (identity bytes); throws with the reason. */
export function verifyBitcoinMpcSignature(text: string, sender: Hex, signature: BitcoinMpcSignature): void {
  const senderBytes = hexToBytes(sender);
  const raw = hexToBytes(signature.signature);
  try {
    if (signature.scheme === 8) {
      verifyBip137(text, senderBytes, raw);
      return;
    }
    const items = parseWitness(raw);
    if (!items) throw new Error('BIP-322 witness is malformed');
    if (senderBytes.length === 20) verifyBip322P2wpkh(text, senderBytes, items);
    else if (senderBytes.length === 32) verifyBip322P2tr(text, senderBytes, items);
    else throw new Error(`sender must be 20 or 32 bytes, got ${senderBytes.length}`);
  } catch (error) {
    throw new Error(
      `[bitcoin-mpc] wallet signature (scheme ${signature.scheme}) does not authorise ${sender}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}
