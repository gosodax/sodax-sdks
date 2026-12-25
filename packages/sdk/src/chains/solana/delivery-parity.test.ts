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

/** The library reads the bytes as one number: a short one, one with zeros in front, and one too long by a zero byte. */
const AS_ONE_NUMBER = ['0x01', '0x0001', `0x00${'11'.repeat(32)}`] as const;

it('reads and writes a Solana address as the Solana library does, damaged ones included', () => {
  const { addresses, encodings } = recordedSeeds('solana');
  expectSameAnswers({ lean: solanaDelivery.address, library, addresses, encodings: [...encodings, ...AS_ONE_NUMBER] });
});
