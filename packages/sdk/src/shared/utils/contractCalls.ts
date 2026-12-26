import { decodeAbiParameters, parseAbiParameters } from 'viem';
import type { Hex } from '@sodax/types';

/** How a list of hub calls is encoded. */
export const CONTRACT_CALLS = parseAbiParameters('(address,uint256,bytes)[]');

/** Whether `data` is an encoded list of at least one call. */
export function holdsContractCalls(data: Hex): boolean {
  try {
    const [calls] = decodeAbiParameters(CONTRACT_CALLS, data);
    return calls.length > 0;
  } catch {
    return false;
  }
}
