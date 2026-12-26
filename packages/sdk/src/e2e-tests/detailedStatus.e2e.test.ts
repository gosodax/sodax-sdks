import { describe, expect, it } from 'vitest';
import { ChainKeys } from '@sodax/types';
import { DETAILED_STATUS_NOT_DELIVERED, isSodaxError, Sodax } from '../index.js';
import { readIntentJournalOutcome } from '../backendApi/detailedStatusRouting.js';
import { chains, features } from '../all.js';

/**
 * Has never existed, so the backend must answer 404: `getDetailedStatus` degrades to the relay and solver only on that
 * status.
 */
const UNKNOWN_TX_HASH = '0x0000000000000000000000000000000000000000000000000000000000000001';

describe('SwapService.getDetailedStatus (e2e, live backend + relay + solver)', () => {
  const sodax = new Sodax({ chains, features });
  const key = { srcChainKey: ChainKeys.ARBITRUM_MAINNET, srcTxHash: UNKNOWN_TX_HASH } as const;

  it('answers 404 for a submit-tx record that does not exist', async () => {
    const record = await sodax.api.swaps.getSubmitTxStatus({
      txHash: key.srcTxHash,
      srcChainKey: key.srcChainKey,
    });

    expect(record.ok).toBe(false);
    expect(!record.ok && isSodaxError(record.error) && record.error.context?.status).toBe(404);
  });

  // The relayer must also answer 404: only `DETAILED_STATUS_NOT_DELIVERED` lets `useDetailedStatus` spend its budget
  // and stop polling.
  it('fails with a budgetable LOOKUP_FAILED when no source can answer for the tx', async () => {
    const result = await sodax.swaps.getDetailedStatus(key);

    expect(result.ok).toBe(false);
    expect(!result.ok && isSodaxError(result.error) && result.error.code).toBe('LOOKUP_FAILED');
    expect(!result.ok && isSodaxError(result.error) && result.error.context?.reason).toBe(
      DETAILED_STATUS_NOT_DELIVERED,
    );
  });

  // A keeper-cancelled intent the solver may still report in flight: only this journal shape lets
  // `getDetailedStatus` read it as FAILED and stop the poll.
  it('reports a cancelled intent closed, with its cancel event, in the durable intent record', async () => {
    const CANCELLED_INTENT_HUB_TX = '0xb723dd7b2b8c1849d51e2f4164be5ac371efa1704da754773b633faa7625d988';

    const intent = await sodax.api.getIntentByTxHash(CANCELLED_INTENT_HUB_TX);

    expect(intent.ok && readIntentJournalOutcome(intent.value)).toEqual({ kind: 'cancelled' });
  });
});
