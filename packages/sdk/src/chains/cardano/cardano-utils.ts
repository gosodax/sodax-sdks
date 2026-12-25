// Bytes pinned to the relay's contract by `cardano-test-vectors.ts`. Only mainnet key-hash payment addresses are valid:
// ADA sent to a datum-less script address is unspendable, and pointer, reward and Byron addresses are not release targets.
import { blake2b } from '@noble/hashes/blake2b';
import type { CardanoDataSignature, CardanoDepositMetadata, CardanoSignDataWire } from '@sodax/types';
import { bytesToHex, hexToBytes, type Hex } from 'viem';
import { CARDANO_KEY_HASH_LEN } from '../../delivery/cardano.js';
import { decodeCbor, type CborValue } from './cardano-cbor.js';

export {
  cardanoAddressFromRecipientBytes,
  cardanoIdentityBytes,
  cardanoRecipientBytes,
  parseCardanoAddress,
  type ParsedCardanoAddress,
} from '../../delivery/cardano.js';

/** Smallest release the relay pays, in lovelace (1 ADA); below it the burned wrapped ADA is never paid out. */
export const CARDANO_MIN_RELEASE_LOVELACE = 1_000_000n;

/** Same size bounds the relay enforces before decoding a `signData` result. */
const MAX_COSE_SIGN1_BYTES = 1024;
const MAX_COSE_KEY_BYTES = 128;

/** CIP-20 label 674 with the payload hash as 64 lowercase hex chars, no `0x` (CIP-20 caps each string at 64 bytes). */
export function cardanoDepositMetadata(payloadHash: string): CardanoDepositMetadata {
  const hash = payloadHash.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(hash)) {
    throw new Error(`payloadHash must be 32 bytes of hex, got "${payloadHash.slice(0, 80)}"`);
  }
  return { '674': { msg: [hash.toLowerCase()] } };
}

/** ASCII `0x<lowercase hex of the message hash>` (66 bytes), signed unhashed so wallets show readable text. */
export function cardanoSignDataPayload(messageHash: Hex): Hex {
  if (!/^0x[0-9a-fA-F]{64}$/.test(messageHash)) {
    throw new Error(`messageHash must be a 0x-prefixed 32-byte hex string, got "${messageHash.slice(0, 80)}"`);
  }
  return bytesToHex(new TextEncoder().encode(messageHash.toLowerCase()));
}

function boundedHexBytes(value: string, label: string, maxBytes: number): Uint8Array {
  const hex = value.replace(/^0x/i, '');
  if (hex.length > maxBytes * 2)
    throw new Error(`${label} is ${Math.ceil(hex.length / 2)} bytes, above the ${maxBytes}-byte limit`);
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error(`${label} must be non-empty hex CBOR`);
  }
  return hexToBytes(`0x${hex}`);
}

function decodeOrThrow(bytes: Uint8Array, label: string): CborValue {
  try {
    return decodeCbor(bytes);
  } catch (error) {
    throw new Error(`${label} malformed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Fails early on a wallet signing a different (e.g. hashed) payload or with a key other than the withdraw `sender`;
 * the COSE signature itself is verified by the relay.
 */
export function cardanoSignDataFields(
  dataSignature: CardanoDataSignature,
  messageHash: Hex,
  sender: Hex,
): { signature: Hex; cardanoSignData: CardanoSignDataWire } {
  const sign1Bytes = boundedHexBytes(dataSignature.signature, 'COSE_Sign1', MAX_COSE_SIGN1_BYTES);
  const keyBytes = boundedHexBytes(dataSignature.key, 'COSE_Key', MAX_COSE_KEY_BYTES);

  let sign1 = decodeOrThrow(sign1Bytes, 'COSE_Sign1');
  if (sign1 !== null && typeof sign1 === 'object' && 'tag' in sign1) sign1 = sign1.value;
  if (!Array.isArray(sign1) || sign1.length !== 4)
    throw new Error('COSE_Sign1 malformed: expected an array of 4 items');
  const [, , payload, signature] = sign1;
  if (!(payload instanceof Uint8Array)) throw new Error('COSE_Sign1 malformed: payload must be attached bytes');
  if (!(signature instanceof Uint8Array) || signature.length !== 64) {
    throw new Error('COSE_Sign1 malformed: signature must be 64 bytes');
  }
  if (bytesToHex(payload) !== cardanoSignDataPayload(messageHash)) {
    throw new Error(
      'wallet signed a payload other than "0x" + hex(messageHash); the scheme-7 payload must be signed unhashed',
    );
  }

  const key = decodeOrThrow(keyBytes, 'COSE_Key');
  if (!(key instanceof Map)) throw new Error('COSE_Key malformed: expected a map');
  const publicKey = key.get(-2n);
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) {
    throw new Error('COSE_Key malformed: -2 must be a 32-byte ed25519 public key');
  }
  const signerHash = bytesToHex(blake2b(publicKey, { dkLen: CARDANO_KEY_HASH_LEN }));
  if (signerHash !== sender.toLowerCase()) {
    throw new Error(`wallet signed with payment key hash ${signerHash}, but the withdrawal sender is ${sender}`);
  }

  return {
    signature: bytesToHex(signature),
    cardanoSignData: { coseSign1: bytesToHex(sign1Bytes), coseKey: bytesToHex(keyBytes) },
  };
}
