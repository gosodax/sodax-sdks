import { DEFAULT_GAS_LIMIT } from '../../utils/fee.js';
import type { Msgs } from '../core/modules/msgs.js';

/**
 * Gas limit when not simulating: an explicit `gas`, else upstream's per-message estimate, which for every
 * message SODAX sends (CosmWasm execute) is 3 × the default limit per message.
 */
export const getGasOptionsBasedOnMessage = ({
  msgs,
  gas,
  simulateTx,
}: {
  msgs: Msgs | Msgs[];
  gas?: number;
  simulateTx: boolean;
}): { gas: string; gasLimit: number; estimateGas: boolean } => {
  const messages = Array.isArray(msgs) ? msgs : [msgs];
  const gasLimit = gas || DEFAULT_GAS_LIMIT * 3 * messages.length;

  return { gas: gasLimit.toString(), gasLimit, estimateGas: simulateTx };
};
