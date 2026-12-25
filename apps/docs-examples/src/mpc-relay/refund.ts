// #region refund
import type { Sodax } from '@sodax/sdk';

// The record types its events as unknown, so narrow the cancel before reading its hash.
const isCancelEvent = (event: unknown): event is { txHash: string } =>
  typeof event === 'object' &&
  event !== null &&
  'eventType' in event &&
  event.eventType === 'intent-cancelled' &&
  'txHash' in event &&
  typeof event.txHash === 'string';

/** Settles the refund of an expired swap and returns its payout hash, or undefined while no cancel is recorded. */
export async function settleRefund(
  sodax: Sodax,
  source: 'monad' | 'zcash',
  srcTxHash: string,
): Promise<string | undefined> {
  // The hub mint of the original deposit is the transaction the intent record is keyed by.
  const deposit = await sodax.spoke[source].waitForDeposit(srcTxHash);
  if (!deposit.ok) throw new Error('Deposit not settled: check the cause', { cause: deposit.error });

  const hubMintHash = deposit.value.txs.hubMint?.hash;
  if (!hubMintHash) throw new Error('Deposit record has no hub mint hash yet');

  const record = await sodax.api.getIntentByTxHash(hubMintHash);
  if (!record.ok) throw new Error('Intent record unavailable: retry', { cause: record.error });

  // SODAX cancels an expired intent on the hub. Until that is recorded, there is no refund to settle.
  const cancel = record.value.events.find(isCancelEvent);
  if (!cancel) return undefined;

  // Notifies the relay of the cancel and waits for the payout on the source network.
  const refund = await sodax.spoke.settleHubRelease(cancel.txHash, source);
  if (!refund.ok)
    throw new Error('Refund not settled: check the cause, then call again', { cause: refund.error.cause });
  return refund.value.dstChainTxHash;
}
// #endregion refund
