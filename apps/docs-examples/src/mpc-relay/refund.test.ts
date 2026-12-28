import { type IntentResponse, Sodax } from '@sodax/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleRefund } from './refund.js';

const hubMintHash = `0x${'cd'.repeat(32)}` as const;
const cancelHash = `0x${'ef'.repeat(32)}` as const;
const payoutHash = '12'.repeat(32);

describe.each([
  { source: 'monad', srcTxHash: `0x${'ab'.repeat(32)}` },
  { source: 'zcash', srcTxHash: 'ab'.repeat(32) },
] as const)('settleRefund to $source', ({ source, srcTxHash }) => {
  afterEach(() => vi.restoreAllMocks());

  /** A minted deposit whose intent record holds `events`; nothing leaves the test. */
  function mockIntent(events: IntentResponse['events']) {
    const sodax = new Sodax();
    const waitForDeposit = vi.spyOn(sodax.spoke[source], 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: {
        depositId: `1-${srcTxHash}-0`,
        status: 'minted',
        createdAt: null,
        txs: { hubMint: { chain: 'sonic', hash: hubMintHash, ts: 0 } },
      },
    });
    const record: IntentResponse = {
      intentHash: `0x${'34'.repeat(32)}`,
      txHash: hubMintHash,
      logIndex: 0,
      chainId: 146,
      blockNumber: 1,
      open: events.length === 0,
      intent: {
        intentId: '1',
        creator: '0x',
        inputToken: '0x',
        outputToken: '0x',
        inputAmount: '1',
        minOutputAmount: '1',
        deadline: '1',
        allowPartialFill: false,
        srcChain: 1,
        dstChain: 1,
        srcAddress: '0x',
        dstAddress: '0x',
        solver: '0x',
        data: '0x',
      },
      events,
    };
    const getIntent = vi.spyOn(sodax.api, 'getIntentByTxHash').mockResolvedValue({ ok: true, value: record });
    const settle = vi.spyOn(sodax.spoke, 'settleHubRelease');
    return { sodax, waitForDeposit, getIntent, settle };
  }

  it('notifies the relay of the hub cancel and returns the payout hash', async () => {
    const { sodax, getIntent, settle } = mockIntent([{ eventType: 'intent-cancelled', txHash: cancelHash }]);
    settle.mockResolvedValue({ ok: true, value: { srcChainTxHash: cancelHash, dstChainTxHash: payoutHash } });

    await expect(settleRefund(sodax, source, srcTxHash)).resolves.toBe(payoutHash);
    expect(getIntent).toHaveBeenCalledWith(hubMintHash);
    expect(settle).toHaveBeenCalledWith(cancelHash, source);
  });

  it('settles nothing while the intent has no cancel, or was filled', async () => {
    for (const events of [[], [{ eventType: 'intent-filled', txHash: cancelHash }]]) {
      const { sodax, settle } = mockIntent(events);
      await expect(settleRefund(sodax, source, srcTxHash)).resolves.toBeUndefined();
      expect(settle).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });

  it('settles nothing without a hub mint or an intent record', async () => {
    const { sodax, waitForDeposit, getIntent, settle } = mockIntent([]);
    getIntent.mockResolvedValueOnce({ ok: false, error: new Error('unavailable') });
    await expect(settleRefund(sodax, source, srcTxHash)).rejects.toThrow('Intent record unavailable');

    waitForDeposit.mockResolvedValueOnce({
      ok: true,
      value: { depositId: `1-${srcTxHash}-0`, status: 'attested', createdAt: null, txs: {} },
    });
    await expect(settleRefund(sodax, source, srcTxHash)).rejects.toThrow('no hub mint hash');

    waitForDeposit.mockResolvedValueOnce({ ok: false, error: new Error('timeout') });
    await expect(settleRefund(sodax, source, srcTxHash)).rejects.toThrow('Deposit not settled');
    expect(settle).not.toHaveBeenCalled();
  });

  it('asks to call again when the payout has not landed', async () => {
    const { sodax, settle } = mockIntent([{ eventType: 'intent-cancelled', txHash: cancelHash }]);
    settle.mockResolvedValue({ ok: false, error: { phase: 'relay', cause: new Error('timeout') } });

    await expect(settleRefund(sodax, source, srcTxHash)).rejects.toThrow('call again');
  });
});
