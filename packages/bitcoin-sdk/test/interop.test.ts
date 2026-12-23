import type { Payment, Signer } from 'bitcoinjs-lib';
import type { ECPairInterface as UpstreamKeyPair } from 'ecpair';
import { describe, expectTypeOf, it } from 'vitest';
import type { ECPairInterface, KeyPair, p2tr } from '../src/index.js';

describe('types an app shares with SODAX', () => {
  it('has the key pair type of ecpair 2, in both directions', () => {
    expectTypeOf<ECPairInterface>().toExtend<UpstreamKeyPair>();
    expectTypeOf<UpstreamKeyPair>().toExtend<ECPairInterface>();
    expectTypeOf<KeyPair>().toExtend<UpstreamKeyPair>();
  });

  it('gives bitcoinjs-lib its own signer and payment types', () => {
    expectTypeOf<KeyPair>().toExtend<Signer>();
    expectTypeOf<ReturnType<typeof p2tr>>().toExtend<Payment>();
  });
});
