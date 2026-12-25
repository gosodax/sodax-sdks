// #region finish
import type { ChainKeys, Sodax } from '@sodax/sdk';

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

/** Does the server's work from the transaction hash alone. Safe to repeat: it never sends funds. */
export async function finishSwap(
  sodax: Sodax,
  srcChainKey: typeof ChainKeys.BITCOIN_MPC_MAINNET | typeof ChainKeys.BASE_MAINNET, // where the user paid
  srcTxHash: string,
) {
  // Brings the deposit to SODAX. After the deadline this is what gets it refunded.
  const settled = await sodax.spoke.settle({
    chainKey: srcChainKey,
    tx: srcTxHash,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused from Bitcoin and Base
  });
  if (!settled.ok) throw settled.error.cause;
  const hubTxHash = settled.value.dstChainTxHash;
  if (!isHex(hubTxHash)) throw new Error('Invalid hub transaction hash');

  // Asks the solver to fill the swap.
  const posted = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
  if (!posted.ok) throw posted.error;
}
// #endregion finish
