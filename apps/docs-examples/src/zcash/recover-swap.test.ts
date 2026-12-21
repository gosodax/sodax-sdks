import { Sodax } from '@sodax/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resumeZcashSwap } from './recover-swap.js';

const srcTxHash = 'ab'.repeat(32);
const hubMintHash = `0x${'cd'.repeat(32)}` as const;

describe('resumeZcashSwap', () => {
  afterEach(() => vi.restoreAllMocks());

  it('waits for the original deposit and sends its hub mint hash to postExecution', async () => {
    const sodax = new Sodax();
    const waitForDeposit = vi.spyOn(sodax.spoke.zcash, 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: {
        depositId: `133-${srcTxHash}-0`,
        status: 'minted',
        createdAt: null,
        txs: { hubMint: { chain: 'sonic', hash: hubMintHash, ts: 0 } },
      },
    });
    const postExecution = vi
      .spyOn(sodax.swaps, 'postExecution')
      .mockResolvedValue({ ok: true, value: { answer: 'OK', intent_hash: hubMintHash } });

    await expect(resumeZcashSwap(sodax, srcTxHash)).resolves.toBe(hubMintHash);
    expect(waitForDeposit).toHaveBeenCalledWith(srcTxHash);
    expect(postExecution).toHaveBeenCalledWith({ intent_tx_hash: hubMintHash });
  });

  it('does not notify the solver before the deposit has a hub mint', async () => {
    const sodax = new Sodax();
    vi.spyOn(sodax.spoke.zcash, 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: { depositId: `133-${srcTxHash}-0`, status: 'attested', createdAt: null, txs: {} },
    });
    const postExecution = vi.spyOn(sodax.swaps, 'postExecution');

    await expect(resumeZcashSwap(sodax, srcTxHash)).rejects.toThrow('no hub mint hash');
    expect(postExecution).not.toHaveBeenCalled();
  });
});
