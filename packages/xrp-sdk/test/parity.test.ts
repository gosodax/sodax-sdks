import { describe, expect, it } from 'vitest';
import upstream from './fixtures/upstream.json' with { type: 'json' };
import { slimLibrary } from './library.js';
import { type Outcome, runScenarios } from './scenarios.js';

const actual = runScenarios(slimLibrary);
const { accounts, broken, named, random, seedTypes, signer } = upstream.results;

/** Refused by both, with a clearer message here than upstream's. */
const REWORDED = [
  'drops "NaN"',
  'token value "NaN"',
  'token value "Infinity"',
  'no type',
  'unknown type',
  'type toString',
  'no Amount',
  'X-address delegate with tag',
  'invoice 3',
  'account transaction 3',
  'Flags 1.5',
  'Flags "5"',
  'Flags {}',
  'Flags true',
  'amount of another type',
  'numeric token value',
];

/** Upstream writes 0 for a number given as text that is not one; signing that is never what the caller meant. */
const REFUSED_ONLY_HERE = ['text flags', 'text operation limit'];

const messageOf = (outcome: Outcome | undefined) => (outcome && 'message' in outcome ? outcome.message : undefined);

describe('matches upstream', () => {
  it('derives accounts and signs messages', () => {
    expect(actual.accounts).toEqual(accounts);
    expect(actual.signer).toBe(signer);
  });

  it('tells ed25519 seeds from secp256k1 and malformed ones', () => {
    expect(actual.seedTypes).toEqual(seedTypes);
  });

  it('runs the captured transactions', () => {
    expect(Object.keys(actual.named)).toEqual(Object.keys(named));
  });

  it.each(Object.entries<Outcome>(named))('signs or refuses %s', (name, expected) => {
    const result = actual.named[name];
    if (REFUSED_ONLY_HERE.includes(name)) return expect(messageOf(result)).toBeDefined();
    if ('hash' in expected) return expect(result).toEqual(expected);
    expect(messageOf(result)).toBeDefined();
    // Upstream names every range error after the class of its own class, `Function`.
    if (!REWORDED.includes(name)) {
      expect(messageOf(result)).toBe(expected.message.replace('Invalid Function:', 'Invalid UInt32:'));
    }
  });

  it('signs random transactions', () => {
    expect(actual.random).toEqual(random);
  });

  it('refuses the broken transactions upstream refuses and signs the others the same', () => {
    const hashes = (outcomes: Outcome[]) => outcomes.map(outcome => ('hash' in outcome ? outcome.hash : 'refused'));
    expect(hashes(actual.broken)).toEqual(hashes(broken));
  });
});
