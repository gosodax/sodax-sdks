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

/** No text is no address, while a bare `0x` is the zero address and a short one is padded. */
const SHORT_FORMS = ['', '0x', '0x2', '2'];

it('reads and writes a Sui address as the Sui SDK does, damaged ones included', () => {
  const { addresses, encodings } = recordedSeeds('sui');
  expectSameAnswers({ lean: suiDelivery.address, library, addresses: [...addresses, ...SHORT_FORMS], encodings });
});
