import { Buffer } from 'buffer';

const WORD_BITS = 26;
const WORD_MASK = (1 << WORD_BITS) - 1;

function toWords(bytes: Uint8Array): number[] {
  const words: number[] = [];
  let pending = 0;
  let bits = 0;
  for (const byte of bytes.toReversed()) {
    pending += byte * 2 ** bits;
    bits += 8;
    if (bits >= WORD_BITS) {
      words.push(pending & WORD_MASK);
      pending = Math.floor(pending / 2 ** WORD_BITS);
      bits -= WORD_BITS;
    }
  }
  words.push(pending);
  while (words.length > 1 && words.at(-1) === 0) words.pop();
  return words;
}

/** The slice of a bn.js number that `@solana/web3.js` reads from a key: little-endian 26-bit words. */
export class KeyNumber {
  readonly negative = 0;
  readonly red = null;
  readonly words: number[];
  readonly length: number;
  readonly #bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
    this.words = toWords(bytes);
    this.length = this.words.length;
  }

  eq(other: { words: ArrayLike<number>; length: number }): boolean {
    return this.length === other.length && this.words.every((word, index) => word === other.words[index]);
  }

  /** Big-endian bytes without leading zeros, left-padded to `length` when it is given. */
  toArrayLike(_type?: unknown, _endian?: 'be', length?: number): Buffer {
    const firstByte = this.#bytes.findIndex(byte => byte !== 0);
    const digits = Buffer.from(this.#bytes.subarray(firstByte === -1 ? this.#bytes.length - 1 : firstByte));
    return length === undefined ? digits : Buffer.concat([Buffer.alloc(length - digits.length), digits]);
  }
}
