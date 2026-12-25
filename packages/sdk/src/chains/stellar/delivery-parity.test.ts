import { Address as StellarAddress } from '@sodax/stellar-sdk';
import * as xdr from '@sodax/stellar-sdk/xdr';
import { expect, it } from 'vitest';
import { stellarDelivery } from '../../delivery/stellar.js';
import { expectSameAnswers, recordedSeeds, type Codec } from '../../test-utils/codecParity.js';

/** The Stellar SDK's own reading of an address, which delivery's code replaced. */
const library: Codec = {
  encode: address => `0x${StellarAddress.fromString(address).toScVal().toXDR('hex')}`,
  decode: encoded =>
    StellarAddress.fromScVal(
      xdr.ScVal.fromXDR(encoded.startsWith('0x') ? encoded.slice(2) : encoded, 'hex'),
    ).toString(),
};

it('reads and writes every kind of Stellar address as the Stellar SDK does, damaged ones included', () => {
  const seeds = recordedSeeds('stellar');
  // Account, contract, muxed account, claimable balance, liquidity pool and muxed contract.
  for (const kind of 'GCMBLW') expect(seeds.addresses.some(address => address.startsWith(kind))).toBe(true);
  expectSameAnswers({ lean: stellarDelivery.address, library, ...seeds });
});
