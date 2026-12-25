// Test-only: asks two address codecs the same questions and expects the same answers, for tests that hold delivery's
// library-free code against the chain library it replaced.
import { expect } from 'vitest';
import addressKinds from '../shared/utils/address-kinds-parity.fixture.json' with { type: 'json' };
import conversions from '../shared/utils/conversion-parity.fixture.json' with { type: 'json' };

export type Codec = { encode: (address: string) => string; decode: (encoded: `0x${string}`) => string };

type Outcome = { result: string } | { throws: true };

export function outcomeOf(call: () => string): Outcome {
  try {
    return { result: call() };
  } catch {
    return { throws: true };
  }
}

/** A repeatable stream of pseudo-random integers below `bound` (mulberry32). */
export function sequence(seed: number): (bound: number) => number {
  let state = seed;
  return bound => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) % bound) | 0;
  };
}

export function randomBytes(next: (bound: number) => number, length: number): Uint8Array {
  return Uint8Array.from({ length }, () => next(256));
}

const EXTRA_CHARACTERS = '0O1lI.xX: -_';

/** `text` with one character replaced, dropped, doubled or written in the other case. */
function mutated(text: string, next: (bound: number) => number, alphabet: string): string {
  const at = next(text.length + 1);
  const character = text.charAt(at);
  const other = alphabet.charAt(next(alphabet.length));
  const flipped = character === character.toUpperCase() ? character.toLowerCase() : character.toUpperCase();
  const replacement = [other, '', character + character, flipped, character + other][next(5)] ?? '';
  return text.slice(0, at) + replacement + text.slice(at + 1);
}

/** Every recorded address and encoding of a chain: the seeds each chain's parity test starts from. */
export function recordedSeeds(chainKey: string): { addresses: string[]; encodings: `0x${string}`[] } {
  const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');
  return {
    addresses: [...conversions.addresses, ...addressKinds.addresses]
      .filter(row => row.chainKey === chainKey)
      .map(row => row.address),
    encodings: [...conversions.decodes, ...addressKinds.decodes]
      .filter(row => row.chainKey === chainKey)
      .map(row => row.encoded)
      .filter(isHex),
  };
}

/**
 * Expects `lean` and `library` to give the same bytes, the same text and the same refusals for every seed and for
 * `rounds` damaged copies of each. `decidedDifference` names the encodings the two are meant to answer differently.
 */
export function expectSameAnswers({
  lean,
  library,
  addresses,
  encodings,
  rounds = 150,
  decidedDifference = () => false,
}: {
  lean: Codec;
  library: Codec;
  addresses: string[];
  encodings: `0x${string}`[];
  rounds?: number;
  decidedDifference?: (encoded: `0x${string}`) => boolean;
}): void {
  const next = sequence(860);
  const alphabet = [...new Set(addresses.join('') + EXTRA_CHARACTERS)].join('');
  const again = <T>(seed: T, damage: (value: T) => T): T[] => {
    const copies = [seed];
    for (let round = 0; round < rounds; round++) {
      const once = damage(seed);
      copies.push(next(4) === 0 ? damage(once) : once);
    }
    return copies;
  };

  const encoded: `0x${string}`[] = [...encodings];
  for (const seed of addresses) {
    for (const address of again(seed, value => mutated(value, next, alphabet))) {
      const expected = outcomeOf(() => library.encode(address));
      expect(
        outcomeOf(() => lean.encode(address)),
        `encode ${JSON.stringify(address)}`,
      ).toEqual(expected);
      if (address === seed && 'result' in expected && expected.result.startsWith('0x')) {
        encoded.push(`0x${expected.result.slice(2)}`);
      }
    }
  }
  for (const seed of encoded) {
    for (const value of again(seed, hex => `0x${mutated(hex.slice(2), next, '0123456789abcdefABCDEF')}` as const)) {
      if (decidedDifference(value)) continue;
      expect(
        outcomeOf(() => lean.decode(value)),
        `decode ${value}`,
      ).toEqual(outcomeOf(() => library.decode(value)));
    }
  }
}
