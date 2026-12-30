// #region recover
import type { Hex, Sodax } from '@sodax/sdk';

const isHubHash = (hash: string | undefined): hash is Hex => hash !== undefined && /^0x[0-9a-fA-F]{64}$/.test(hash);

/** Resumes a swap from the hash of the payment that was already sent. Never sends a second payment. */
export async function resumeXrpSwap(sodax: Sodax, srcTxHash: string): Promise<Hex> {
  // Notifies the relay again and waits until the payment is credited on the hub.
  const deposit = await sodax.spoke.xrp.waitForDeposit(srcTxHash);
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
