import type { Hex, Sodax, SpokeChainKey } from '@sodax/sdk';

// #region delivery
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';

// srcTxHash and srcChainKey: intentDeliveryInfo from swap(); recipientOnMonad: the intent's dstAddress
const status = await sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash });
const summary = status.ok ? summarizeSwapStatus(status.value) : undefined;

if (summary?.state === 'solved' && summary.fillTxHash) {
  // On a Monad destination the fill is a hub tx; the payout is a separate release on Monad
  const delivery = await sodax.swaps.waitForIntentDelivery({
    chainId: ChainKeys.MONAD_MAINNET,
    fillTxHash: summary.fillTxHash,
    recipient: recipientOnMonad,
  });
  if (delivery.ok) console.log('Paid out on Monad:', delivery.value.dstTxHash);
}
// #endregion delivery

// Built in the earlier steps; declared here so the shown region compiles.
declare const sodax: Sodax;
declare const srcChainKey: SpokeChainKey;
declare const srcTxHash: string;
declare const recipientOnMonad: Hex;
