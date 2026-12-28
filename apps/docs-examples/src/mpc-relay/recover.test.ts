import { Sodax } from '@sodax/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resumeSwap } from './recover.js';

const hubMintHash = `0x${'cd'.repeat(32)}` as const;

describe.each([
  { source: 'monad', srcTxHash: `0x${'ab'.repeat(32)}` },
  { source: 'zcash', srcTxHash: 'ab'.repeat(32) },
] as const)('resumeSwap from $source', ({ source, srcTxHash }) => {
  afterEach(() => vi.restoreAllMocks());

  it('waits for the original deposit and sends its hub mint hash to postExecution, without a second deposit', async () => {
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
    const postExecution = vi
      .spyOn(sodax.swaps, 'postExecution')
      .mockResolvedValue({ ok: true, value: { answer: 'OK', intent_hash: hubMintHash } });
    const deposit = vi.spyOn(sodax.spoke[source], 'deposit');

    await expect(resumeSwap(sodax, source, srcTxHash)).resolves.toBe(hubMintHash);
    expect(waitForDeposit).toHaveBeenCalledWith(srcTxHash);
    expect(postExecution).toHaveBeenCalledWith({ intent_tx_hash: hubMintHash });
    expect(deposit).not.toHaveBeenCalled();
  });

  it('does not notify the solver before the deposit has a hub mint', async () => {
    const sodax = new Sodax();
    vi.spyOn(sodax.spoke[source], 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: { depositId: `1-${srcTxHash}-0`, status: 'attested', createdAt: null, txs: {} },
    });
    const postExecution = vi.spyOn(sodax.swaps, 'postExecution');

    await expect(resumeSwap(sodax, source, srcTxHash)).rejects.toThrow('no hub mint hash');
    expect(postExecution).not.toHaveBeenCalled();
  });

  it('asks to wait again with the same hash when the deposit has not settled', async () => {
    const sodax = new Sodax();
    vi.spyOn(sodax.spoke[source], 'waitForDeposit').mockResolvedValue({ ok: false, error: new Error('timeout') });
    const postExecution = vi.spyOn(sodax.swaps, 'postExecution');

    await expect(resumeSwap(sodax, source, srcTxHash)).rejects.toThrow('call again with the same hash');
    expect(postExecution).not.toHaveBeenCalled();
  });
});
