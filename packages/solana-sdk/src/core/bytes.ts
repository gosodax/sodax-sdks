import { base58 } from '@scure/base';

export function decodeBase58(value: string): Uint8Array {
  try {
    return base58.decode(value);
  } catch {
    throw new Error('Non-base58 character');
  }
}

export const encodeBase58 = (bytes: Uint8Array): string => base58.encode(bytes);

/** Reads Solana wire data; every read past the end throws, as web3.js's guarded array helpers do. */
export class ByteReader {
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  u8(): number {
    const byte = this.bytes[this.offset];
    if (byte === undefined) throw new Error('Reached end of buffer unexpectedly');
    this.offset += 1;
    return byte;
  }

  take(length: number): Uint8Array {
    const end = this.offset + length;
    if (end > this.bytes.length) throw new Error('Reached end of buffer unexpectedly');
    const slice = this.bytes.slice(this.offset, end);
    this.offset = end;
    return slice;
  }

  rest(): Uint8Array {
    return this.take(this.bytes.length - this.offset);
  }

  /** Solana's compact-u16 ("shortvec") length prefix. */
  length(): number {
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = this.u8();
      length |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return length;
    }
  }

  list<T>(read: () => T): T[] {
    return Array.from({ length: this.length() }, read);
  }
}

export function encodeLength(length: number): number[] {
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0x7f) {
    bytes.push((remaining & 0x7f) | 0x80);
    remaining >>= 7;
  }
  bytes.push(remaining);
  return bytes;
}

/** Joins the parts and throws web3.js's error when they exceed the packet buffer it encodes into. */
export function concatBytes(parts: ArrayLike<number>[], maxLength: number): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  if (total > maxLength) throw new RangeError('encoding overruns Uint8Array');
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

export function assertLength(bytes: Uint8Array, length: number, label: string): Uint8Array {
  if (bytes.length !== length) throw new TypeError(`${label} requires (length ${length}) Uint8Array`);
  return bytes;
}
