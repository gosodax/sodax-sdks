import { Sodax } from '@sodax/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resumeXrpSwap } from './recover.js';

const srcTxHash = `0x${'ab'.repeat(32)}`;
const hubMintHash = `0x${'cd'.repeat(32)}` as const;

describe('resumeXrpSwap', () => {
  afterEach(() => vi.restoreAllMocks());

  it('waits for the original payment and notifies the solver, without a second payment', async () => {
    const sodax = new Sodax();
    const waitForDeposit = vi.spyOn(sodax.spoke.xrp, 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: {
        depositId: `66-${srcTxHash}-0`,
        status: 'minted',
        createdAt: null,
        txs: { hubMint: { chain: 'sonic', hash: hubMintHash, ts: 0 } },
      },
    });
    const postExecution = vi
      .spyOn(sodax.swaps, 'postExecution')
      .mockResolvedValue({ ok: true, value: { answer: 'OK', intent_hash: hubMintHash } });
    const deposit = vi.spyOn(sodax.spoke.xrp, 'deposit');

    await expect(resumeXrpSwap(sodax, srcTxHash)).resolves.toBe(hubMintHash);
    expect(waitForDeposit).toHaveBeenCalledWith(srcTxHash);
    expect(postExecution).toHaveBeenCalledWith({ intent_tx_hash: hubMintHash });
    expect(deposit).not.toHaveBeenCalled();
  });

  it('asks to call again with the same hash when the payment has not settled', async () => {
    const sodax = new Sodax();
    vi.spyOn(sodax.spoke.xrp, 'waitForDeposit').mockResolvedValue({ ok: false, error: new Error('timeout') });
    const postExecution = vi.spyOn(sodax.swaps, 'postExecution');

    await expect(resumeXrpSwap(sodax, srcTxHash)).rejects.toThrow('call again with the same hash');
    expect(postExecution).not.toHaveBeenCalled();
  });
});
