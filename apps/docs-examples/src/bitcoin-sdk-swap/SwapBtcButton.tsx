// #region react
import { useBitcoinPayment, useDetailedStatus, useQuote, useSodaxContext } from '@sodax/dapp-kit';
import { ChainKeys, type IBitcoinWalletProvider, isIndeterminateOutcomeError } from '@sodax/sdk';
import { useCallback, useEffect, useState } from 'react';
import { finishSwap } from './finish-swap';
import { type BtcSwapOrder, btcQuoteRequest, createBtcSwap, submitSwap, toSwapState } from './swap-btc';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const AMOUNT = 100_000n; // sats

export function SwapBtcButton({
  walletProvider,
  recipient,
}: {
  walletProvider: IBitcoinWalletProvider | undefined;
  recipient: string;
}) {
  const { sodax } = useSodaxContext();
  const { payment, pay, resume, clear } = useBitcoinPayment<BtcSwapOrder>({
    params: {
      storageKey: 'btc-swap', // in localStorage
      submit: (order, txHash) => submitSwap(sodax, { ...order, txHash }),
    },
  });
  const { mutateAsync: resumePayment } = resume;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = useCallback(async (step: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    await step().catch(e => setError(e instanceof Error ? e.message : 'Something went wrong'));
    setBusy(false);
  }, []);

  // After a reload, carry on with the saved payment.
  const isReloaded = Boolean(payment) && pay.isIdle && resume.isIdle;
  useEffect(() => {
    if (isReloaded) run(resumePayment);
  }, [isReloaded, run, resumePayment]);

  const payload = busy || payment ? undefined : btcQuoteRequest(sodax, AMOUNT);
  const { data: quote } = useQuote({ params: { payload } });
  const quotedUsdc = payload && quote?.ok ? quote.value.quoted_amount : undefined;

  const { data: status, refetch } = useDetailedStatus({
    params: { srcChainKey: BITCOIN, srcTxHash: payment?.sent ? payment.txHash : undefined },
  });
  const state = status ? toSwapState(status) : 'pending';

  const swap = async () => {
    if (!walletProvider || !quotedUsdc) return;
    await pay.mutateAsync(await createBtcSwap({ sodax, walletProvider, amount: AMOUNT, recipient, quotedUsdc }));
  };

  /** SODAX may never have got the swap, so submit it again. If it is still stopped, finish it here. */
  const finish = async (txHash: string) => {
    const [submitted] = await Promise.allSettled([resumePayment()]);
    const { data: latest } = await refetch();
    if (latest && toSwapState(latest) === 'stopped') await finishSwap(sodax, BITCOIN, txHash).finally(refetch);
    else if (submitted.status === 'rejected' && !latest?.ok) throw submitted.reason;
  };

  if (!payment) {
    return (
      <>
        <p>{quotedUsdc ? `You get about ${(Number(quotedUsdc) / 1e6).toFixed(2)} USDC` : 'No quote available yet'}</p>
        <button type="button" disabled={busy || !walletProvider || !quotedUsdc} onClick={() => run(swap)}>
          Swap BTC to USDC
        </button>
        <p>{error}</p>
      </>
    );
  }

  const { txHash, deadline } = payment;
  // Too late to send it again, and Bitcoin does not show it: only the user can decide to give up on it.
  const isMissing = !busy && Number(deadline) * 1_000 < Date.now() && isIndeterminateOutcomeError(resume.error);
  return (
    <>
      <p>Bitcoin transaction: {txHash}</p>
      {state === 'solved' && (
        <>
          <p>Done. The USDC reaches Base within minutes.</p>
          <button type="button" onClick={() => clear(txHash)}>
            Swap again
          </button>
        </>
      )}
      {state === 'failed' && (
        <>
          <p>The swap failed. Your BTC comes back within an hour after the 2-hour deadline, less a 2,000 sat fee.</p>
          <button type="button" disabled={busy} onClick={() => clear(txHash)}>
            My BTC is back
          </button>
          <button type="button" disabled={busy} onClick={() => run(() => finishSwap(sodax, BITCOIN, txHash))}>
            It has not come back
          </button>
        </>
      )}
      {state === 'stopped' && (
        <>
          <p>The swap stopped. Finish it here, and keep this page open for up to an hour.</p>
          <button type="button" disabled={busy} onClick={() => run(() => finish(txHash))}>
            Finish the swap
          </button>
        </>
      )}
      {state === 'pending' && (busy || !error) && (
        <p>
          {payment.sent && !busy
            ? 'BTC sent. The swap takes 10 to 60 minutes. You can close this page.'
            : 'Sending your BTC. Keep this page open.'}
        </p>
      )}
      {state === 'pending' && error && !busy && (
        <button type="button" onClick={() => run(resumePayment)}>
          Try again
        </button>
      )}
      {isMissing && (
        <button type="button" onClick={() => run(async () => clear(txHash))}>
          No block explorer shows it: start over
        </button>
      )}
      <p>{error}</p>
    </>
  );
}
// #endregion react
