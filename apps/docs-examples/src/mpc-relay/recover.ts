// #region recover
import type { Hex, Sodax } from '@sodax/sdk';

const isHubHash = (hash: string | undefined): hash is Hex => hash !== undefined && /^0x[0-9a-fA-F]{64}$/.test(hash);

/** Resumes a swap from the original deposit's transaction hash. Never sends a second deposit. */
export async function resumeSwap(sodax: Sodax, source: 'monad' | 'zcash', srcTxHash: string): Promise<Hex> {
  // Re-notifies the relay and waits for the hub mint of the deposit that was already sent.
  const deposit = await sodax.spoke[source].waitForDeposit(srcTxHash);
  if (!deposit.ok) {
    throw new Error('Deposit not settled yet: back off and call again with the same hash', { cause: deposit.error });
  }

  const hubMintHash = deposit.value.txs.hubMint?.hash;
  if (!isHubHash(hubMintHash)) throw new Error('Deposit record has no hub mint hash yet');

  // Tells the solver the intent is live on the hub. Then poll getDetailedStatus with the original srcTxHash.
  const notified = await sodax.swaps.postExecution({ intent_tx_hash: hubMintHash });
  if (!notified.ok) {
    throw new Error('Solver notification failed: retry with the same hub hash', { cause: notified.error });
  }
  return hubMintHash;
}
// #endregion recover
