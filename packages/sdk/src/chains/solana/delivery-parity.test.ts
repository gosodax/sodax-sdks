import { PublicKey } from '@sodax/solana-sdk';
import { hexToBytes, toHex } from 'viem';
import { it } from 'vitest';
import { solanaDelivery } from '../../delivery/solana.js';
import { expectSameAnswers, recordedSeeds, type Codec } from '../../test-utils/codecParity.js';

/** The Solana library's own reading of an address, which delivery's code replaced. */
const library: Codec = {
  encode: address => toHex(new PublicKey(address).toBytes()),
  decode: encoded => new PublicKey(hexToBytes(encoded)).toBase58(),
};

it('reads and writes a Solana address as the Solana library does, damaged ones included', () => {
  expectSameAnswers({ lean: solanaDelivery.address, library, ...recordedSeeds('solana') });
});
