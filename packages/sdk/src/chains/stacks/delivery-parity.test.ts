import { Cl, cvToString, deserializeCV, serializeCV } from '@sodax/libs/stacks/core';
import { hexToBytes } from 'viem';
import { it } from 'vitest';
import { stacksDelivery } from '../../delivery/stacks.js';
import { expectSameAnswers, recordedSeeds, type Codec } from '../../test-utils/codecParity.js';

/** The Stacks library's own reading of a principal, which delivery's code replaced. */
const library: Codec = {
  encode: address => `0x${serializeCV(Cl.principal(address))}`,
  decode: encoded => cvToString(deserializeCV(hexToBytes(encoded))),
};

const STANDARD_PRINCIPAL = 5;
const CONTRACT_PRINCIPAL = 6;

/** The library prints any Clarity value; delivery refuses bytes that are no principal. */
function isNoPrincipal(encoded: `0x${string}`): boolean {
  try {
    const [type] = hexToBytes(encoded);
    return type !== STANDARD_PRINCIPAL && type !== CONTRACT_PRINCIPAL;
  } catch {
    return false;
  }
}

/** A contract principal cut off before the byte that holds its name's length, which the library reads as no name. */
const WITHOUT_NAME_LENGTH = '0x06167401f0b79098323d5944091124a26fab02be0db4';

it('reads and writes a Stacks principal as the Stacks library does, damaged ones included', () => {
  const { addresses, encodings } = recordedSeeds('stacks');
  expectSameAnswers({
    lean: stacksDelivery.address,
    library,
    addresses,
    encodings: [...encodings, WITHOUT_NAME_LENGTH],
    decidedDifference: isNoPrincipal,
  });
});
