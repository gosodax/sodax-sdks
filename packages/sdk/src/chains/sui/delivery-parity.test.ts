import { bcs } from '@mysten/sui/bcs';
import { hexToBytes, toHex } from 'viem';
import { it } from 'vitest';
import { suiDelivery } from '../../delivery/sui.js';
import { expectSameAnswers, recordedSeeds, type Codec } from '../../test-utils/codecParity.js';

/** The Sui SDK's own reading of an address, which delivery's code replaced. */
const library: Codec = {
  encode: address => toHex(bcs.Address.serialize(address).toBytes()),
  decode: encoded => bcs.Address.parse(hexToBytes(encoded)),
};

it('reads and writes a Sui address as the Sui SDK does, damaged ones included', () => {
  expectSameAnswers({ lean: suiDelivery.address, library, ...recordedSeeds('sui') });
});
