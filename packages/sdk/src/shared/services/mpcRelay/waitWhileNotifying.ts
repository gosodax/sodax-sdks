import type { HttpUrl, Result } from '@sodax/types';
import { type DepositRecord, notify } from './MpcRelayApiService.js';

/**
 * Repeats {@link notify} until `wait` settles: the relay accepts a tx it cannot confirm yet and never re-checks it.
 * Nobody awaits the repeats, so an input `notify` would throw on is refused before the first one is scheduled.
 */
export async function waitWhileNotifying(
  { apiUrl, chainId, txHash, type }: { apiUrl: HttpUrl; chainId: string; txHash: string; type?: 'withdrawal' },
  intervalMs: number,
  wait: () => Promise<Result<DepositRecord>>,
): Promise<Result<DepositRecord>> {
  if (typeof chainId !== 'string' || !chainId)
    return { ok: false, error: new Error('mpc-relay: cannot wait without a chain id') };
  if (typeof txHash !== 'string' || !txHash)
    return { ok: false, error: new Error('mpc-relay: cannot wait without a transaction hash') };
  const renotify = setInterval(() => {
    void notify(apiUrl, chainId, txHash, ...(type ? [type] : []));
  }, intervalMs);
  try {
    return await wait();
  } finally {
    clearInterval(renotify);
  }
}
