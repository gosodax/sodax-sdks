// #region react
import { useDetailedStatus, useQuote, useSodaxContext } from '@sodax/dapp-kit';
import { ChainKeys, type IBitcoinWalletProvider } from '@sodax/sdk';
import { useCallback, useEffect, useState } from 'react';
import { finishSwap } from './finish-swap';
import { btcQuoteRequest, type SavedSwap, sendBtc, signBtc, submitSwap, toSwapState } from './swap-btc';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const AMOUNT = 100_000n; // sats
const KEY = 'btc-swap';
const store = {
  load: (): SavedSwap | undefined => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined,
  save: (swap: SavedSwap) => localStorage.setItem(KEY, JSON.stringify(swap)),
  clear: (txHash: string) => {
    if (store.load()?.submission.txHash === txHash) localStorage.removeItem(KEY);
  },
};

export function SwapBtcButton({
  walletProvider,
  recipient,
}: {
  walletProvider: IBitcoinWalletProvider | undefined;
  recipient: string;
}) {
  const { sodax } = useSodaxContext();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [txHash, setTxHash] = useState<string>(); // set once the BTC is sent
  const [error, setError] = useState('');

  const run = useCallback(async (step: () => Promise<void>) => {
    setBusy(true);
    setError('');
    await step().catch(e => setError(e instanceof Error ? e.message : 'Something went wrong'));
    setSaved(Boolean(store.load()));
    setBusy(false);
  }, []);

  /** Sends and submits the saved swap. Safe to repeat, and needs no wallet. */
  const resume = useCallback(async () => {
    const submission = await sendBtc(sodax, store);
    await submitSwap(sodax, submission).finally(() => setTxHash(submission.txHash));
  }, [sodax]);

  // After a reload, carry on with the saved swap.
  useEffect(() => {
    if (!store.load()) return;
    setSaved(true);
    void run(resume);
  }, [run, resume]);

  const payload = busy || saved ? undefined : btcQuoteRequest(sodax, AMOUNT);
  const { data: quote } = useQuote({ params: { payload } });
  const quotedUsdc = payload && quote?.ok ? quote.value.quoted_amount : undefined;

  const { data: status, refetch } = useDetailedStatus({ params: { srcChainKey: BITCOIN, srcTxHash: txHash } });
  const state = status ? toSwapState(status) : 'pending';
  useEffect(() => {
    if (txHash && (state === 'solved' || state === 'failed')) store.clear(txHash);
  }, [txHash, state]);

  const onClick = async () => {
    if (txHash && state === 'stopped') {
      // SODAX may never have got the swap, so submit it again. If it is still stopped, finish it here.
      const [submitted] = await Promise.allSettled([resume()]);
      const { data: latest } = await refetch();
      if (latest && toSwapState(latest) === 'stopped') await finishSwap(sodax, BITCOIN, txHash).finally(refetch);
      else if (submitted.status === 'rejected' && !latest?.ok) throw submitted.reason;
      return;
    }
    if (!store.load() && walletProvider && quotedUsdc) {
      await signBtc({ sodax, walletProvider, amount: AMOUNT, recipient, quotedUsdc }, store);
    }
    await resume();
  };

  if (state === 'solved') return <p>Done. The USDC reaches Base within minutes.</p>;
  if (state === 'failed') return <p>The swap failed. Your BTC will be sent back.</p>;
  if (txHash && state === 'pending' && !busy && !error) {
    return <p>BTC sent. The swap takes 10 to 60 minutes. You can close this page.</p>;
  }
  return (
    <>
      {state === 'stopped' && <p>The swap stopped. Finish it here, and keep this page open for up to an hour.</p>}
      {!saved && (
        <p>{quotedUsdc ? `You get about ${(Number(quotedUsdc) / 1e6).toFixed(2)} USDC` : 'No quote available yet'}</p>
      )}
      <button
        type="button"
        disabled={busy || (!saved && (!walletProvider || !quotedUsdc))}
        onClick={() => run(onClick)}
      >
        {state === 'stopped' ? 'Finish the swap' : saved ? 'Try again' : 'Swap BTC to USDC'}
      </button>
      <p>{error}</p>
    </>
  );
}
// #endregion react
