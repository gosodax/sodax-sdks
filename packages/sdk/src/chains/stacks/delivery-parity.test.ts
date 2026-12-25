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

it('reads and writes a Stacks principal as the Stacks library does, damaged ones included', () => {
  expectSameAnswers({
    lean: stacksDelivery.address,
    library,
    ...recordedSeeds('stacks'),
    decidedDifference: isNoPrincipal,
  });
});
