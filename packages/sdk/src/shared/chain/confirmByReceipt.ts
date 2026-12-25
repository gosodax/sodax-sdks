import type { Result, SpokeChainKey } from '@sodax/types';
import type { ConfirmBeforeRelay } from './ChainContract.js';

type ReceiptReader<K extends SpokeChainKey> = {
  waitForTransactionReceipt: (params: { txHash: string; chainKey: K }) => Promise<Result<{ status: string }>>;
};

/** Confirms a transaction by its receipt: anything but a successful one refuses the relay. */
export function confirmByReceipt<K extends SpokeChainKey>(service: ReceiptReader<K>): ConfirmBeforeRelay<K> {
  return async params => {
    const receipt = await service.waitForTransactionReceipt(params);
    return receipt.ok && receipt.value.status === 'success'
      ? { ok: true, value: true }
      : { ok: false, error: new Error('TRANSACTION_VERIFICATION_FAILED') };
  };
}
