// Bytes pinned to the relay's contract by `cardano-test-vectors.ts`. Only mainnet key-hash payment addresses are valid:
// ADA sent to a datum-less script address is unspendable, and pointer, reward and Byron addresses are not release targets.
import { base58, bech32 } from '@scure/base';
import { bytesToHex, hexToBytes, type Hex } from 'viem';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

export const CARDANO_KEY_HASH_LEN = 28;
const ENTERPRISE_LEN = 1 + CARDANO_KEY_HASH_LEN;
const BASE_LEN = 1 + 2 * CARDANO_KEY_HASH_LEN;
const MAINNET_NETWORK_ID = 1;
const MAINNET_HRP = 'addr';
/** Longest address string accepted; real ones are about 110 characters. Bounds the bech32 and base58 work. */
const MAX_ADDRESS_CHARS = 200;
/** Byron addresses are base58 of CBOR `[#6.24(bytes), crc32]`: array(2), tag 24, bstr. */
const BYRON_CBOR_PREFIX = [0x82, 0xd8, 0x18];

export type ParsedCardanoAddress = {
  /** Raw address bytes: 29 (enterprise) or 57 (base). */
  bytes: Uint8Array;
  kind: 'base' | 'enterprise';
  paymentHash: Uint8Array;
};

/** Throws a specific error for every other kind, length or network. */
function parseCardanoAddressBytes(raw: Uint8Array): ParsedCardanoAddress {
  const header = raw[0];
  if (header === undefined) throw new Error('Cardano address is empty');
  const type = header >> 4;
  const networkId = header & 0x0f;
  if (type === 8) throw new Error('Byron (legacy) Cardano addresses are not supported; use a Shelley addr… address');
  if (type === 4 || type === 5) {
    throw new Error('Cardano pointer addresses are not supported; use an enterprise or base address');
  }
  if (type === 14 || type === 15) throw new Error('Cardano reward (stake) addresses cannot receive payments');
  if (type > 7) throw new Error(`unknown Cardano address header type ${type}`);

  const kind = type <= 3 ? 'base' : 'enterprise';
  const expectedLen = kind === 'base' ? BASE_LEN : ENTERPRISE_LEN;
  if (raw.length !== expectedLen)
    throw new Error(`Cardano ${kind} address must be ${expectedLen} bytes, got ${raw.length}`);
  // Header bit 0 set marks a script payment credential (types 1, 3, 7).
  if ((type & 1) === 1) {
    throw new Error(
      'Cardano address has a script payment credential; only key-hash payment addresses are accepted (ADA sent to a script without a datum is unspendable)',
    );
  }
  if (networkId !== MAINNET_NETWORK_ID) {
    throw new Error(`Cardano address network id ${networkId} is not mainnet (expected ${MAINNET_NETWORK_ID})`);
  }
  const bytes = Uint8Array.from(raw);
  return { bytes, kind, paymentHash: bytes.slice(1, 1 + CARDANO_KEY_HASH_LEN) };
}

function isByronBase58(address: string): boolean {
  try {
    const raw = base58.decode(address);
    return BYRON_CBOR_PREFIX.every((b, i) => raw[i] === b);
  } catch {
    return false;
  }
}

/** `addr1…` only; throws unless it is a key-hash enterprise or base address. */
export function parseCardanoAddress(address: string): ParsedCardanoAddress {
  if (address.length > MAX_ADDRESS_CHARS) {
    throw new Error(`Cardano address is ${address.length} characters, above the ${MAX_ADDRESS_CHARS}-character limit`);
  }
  let decoded: { prefix: string; words: number[] };
  try {
    // Base addresses are 103+ characters, beyond bech32's default 90-character limit.
    decoded = bech32.decode(address as `${string}1${string}`, MAX_ADDRESS_CHARS);
  } catch (error) {
    if (isByronBase58(address)) {
      throw new Error('Byron (legacy) Cardano addresses are not supported; use a Shelley addr… address');
    }
    throw new Error(`invalid Cardano bech32 address: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = parseCardanoAddressBytes(bech32.fromWords(decoded.words));
  if (decoded.prefix !== MAINNET_HRP) {
    throw new Error(`Cardano address prefix "${decoded.prefix}" is not mainnet (expected "${MAINNET_HRP}")`);
  }
  return parsed;
}

/** The full raw address (29 or 57 bytes), not a padded word. */
export function cardanoRecipientBytes(address: string): Hex {
  return bytesToHex(parseCardanoAddress(address).bytes);
}

/** The 28-byte payment key hash. */
export function cardanoIdentityBytes(address: string): Hex {
  return bytesToHex(parseCardanoAddress(address).paymentHash);
}

/** Inverse of `cardanoRecipientBytes`. */
export function cardanoAddressFromRecipientBytes(recipient: string): string {
  const raw = hexToBytes(recipient as Hex);
  if (raw.length !== ENTERPRISE_LEN && raw.length !== BASE_LEN) {
    throw new Error(
      `Cardano recipient must be the raw address (${ENTERPRISE_LEN} or ${BASE_LEN} bytes), got ${raw.length}; a ${CARDANO_KEY_HASH_LEN}-byte key hash cannot be turned back into an address`,
    );
  }
  const parsed = parseCardanoAddressBytes(raw);
  return bech32.encode(MAINNET_HRP, bech32.toWords(parsed.bytes), MAX_ADDRESS_CHARS);
}

/** Only the raw recipient bytes decode: the 28-byte identity does not say which stake part its address had. */
const address = {
  encode: cardanoIdentityBytes,
  decode: cardanoAddressFromRecipientBytes,
  encodeRecipient: cardanoRecipientBytes,
  encodeToken: cardanoIdentityBytes,
} satisfies AddressCodec;

/** Floor over the caller's settlement timeout: the relay waits 15 confirmations (~5 min), then submits to NEAR and mints. */
export const CARDANO_SETTLEMENT_FLOOR_MS = 900_000;

/** How often to re-notify the relay while waiting for a deposit; `/notify` is idempotent. */
export const CARDANO_RENOTIFY_INTERVAL_MS = 30_000;

export const cardanoDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {
    cardano: {
      settlementFloorMs: CARDANO_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: CARDANO_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'CARDANO'>;
