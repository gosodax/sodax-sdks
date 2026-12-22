import { hashes, Point } from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { Buffer } from 'buffer';
import { decodeBase58, encodeBase58 } from './bytes.js';
import { KeyNumber } from './key-number.js';

hashes.sha512 = sha512;

const PUBLIC_KEY_LENGTH = 32;
const MAX_SEED_LENGTH = 32;
const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress');

/** The part of a public key SODAX reads; `@solana/web3.js` keys satisfy it too. */
export interface PublicKeyLike {
  toBase58(): string;
  toBytes(): Uint8Array;
}

export type PublicKeyInitData = string | Uint8Array | number[] | PublicKeyLike;

/** Left-pads short input with zeros and accepts longer input only when the excess is zeros, as web3.js does. */
function toKeyBytes(value: Exclude<PublicKeyInitData, string>): Uint8Array {
  const input = 'toBytes' in value ? value.toBytes() : Uint8Array.from(value);
  const excess = Math.max(input.length - PUBLIC_KEY_LENGTH, 0);
  if (input.subarray(0, excess).some(byte => byte !== 0)) throw new Error('Invalid public key input');
  const key = new Uint8Array(PUBLIC_KEY_LENGTH);
  key.set(input.subarray(excess), PUBLIC_KEY_LENGTH - (input.length - excess));
  return key;
}

function fromBase58(value: string): Uint8Array {
  const bytes = decodeBase58(value);
  if (bytes.length !== PUBLIC_KEY_LENGTH) throw new Error('Invalid public key input');
  return bytes;
}

function isOnCurve(bytes: Uint8Array): boolean {
  try {
    Point.fromBytes(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Works wherever a `@solana/web3.js` key does, both in its types and inside its functions. */
export class PublicKey implements PublicKeyLike {
  readonly #bytes: Uint8Array;

  constructor(value: PublicKeyInitData) {
    this.#bytes = typeof value === 'string' ? fromBase58(value) : toKeyBytes(value);
  }

  equals(other: PublicKeyLike): boolean {
    return this.toBase58() === other.toBase58();
  }

  toBase58(): string {
    return encodeBase58(this.#bytes);
  }

  toJSON(): string {
    return this.toBase58();
  }

  toBytes(): Uint8Array {
    return this.#bytes.slice();
  }

  toBuffer(): Buffer {
    return Buffer.from(this.#bytes);
  }

  toString(): string {
    return this.toBase58();
  }

  /** Borsh encoding, which stores the key as a little-endian number. */
  encode(): Buffer {
    return this.toBuffer().reverse();
  }

  /** `@solana/web3.js` reads this field from every key it is given. */
  get _bn(): KeyNumber {
    return new KeyNumber(this.#bytes);
  }

  get [Symbol.toStringTag](): string {
    return `PublicKey(${this.toString()})`;
  }

  /** Finds the highest bump whose derived address falls off the curve, and that bump. */
  static findProgramAddressSync(seeds: Uint8Array[], programId: PublicKeyLike): [PublicKey, number] {
    if (seeds.some(seed => seed.length > MAX_SEED_LENGTH)) throw new TypeError('Max seed length exceeded');
    for (let bump = 255; bump > 0; bump--) {
      const address = sha256(Buffer.concat([...seeds, Uint8Array.of(bump), programId.toBytes(), PDA_MARKER]));
      if (!isOnCurve(address)) return [new PublicKey(address), bump];
    }
    throw new Error('Unable to find a viable program address nonce');
  }
}
