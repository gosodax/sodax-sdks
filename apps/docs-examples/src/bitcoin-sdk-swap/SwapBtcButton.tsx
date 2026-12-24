// #region react
import { useDetailedStatus, useQuote, useSodaxContext } from '@sodax/dapp-kit';
import { ChainKeys, type IBitcoinWalletProvider, summarizeSwapStatus } from '@sodax/sdk';
import { useEffect, useState } from 'react';
import { btcQuoteRequest, sendBtc, submitSwap } from './swap-btc';

const AMOUNT = 100_000n; // sats
const KEY = 'btc-swap';
const store = {
  load: () => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined,
  save: (swap: object) => localStorage.setItem(KEY, JSON.stringify(swap)),
  clear: () => localStorage.removeItem(KEY),
};
const toMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong');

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
  const [txHash, setTxHash] = useState<string>();
  const [error, setError] = useState('');

  // After a reload, submit the saved swap again. This needs no wallet.
  useEffect(() => {
    if (!store.load()) return;
    setSaved(true);
    submitSwap(sodax, store).then(setTxHash, e => setError(toMessage(e)));
  }, [sodax]);

  const payload = busy || saved ? undefined : btcQuoteRequest(sodax, AMOUNT);
  const { data: quote } = useQuote({ params: { payload } });
  const quotedUsdc = payload && quote?.ok ? quote.value.quoted_amount : undefined;

  const { data: status } = useDetailedStatus({
    params: { srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET, srcTxHash: txHash },
  });
  const state = status?.ok ? summarizeSwapStatus(status.value).state : 'pending';
  useEffect(() => {
    if (state !== 'pending') store.clear();
  }, [state]);

  const onClick = async () => {
    setBusy(true);
    setError('');
    try {
      if (!store.load() && walletProvider && quotedUsdc) {
        await sendBtc({ sodax, walletProvider, amount: AMOUNT, recipient, quotedUsdc }, store);
      }
      setTxHash(await submitSwap(sodax, store));
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setSaved(Boolean(store.load()));
      setBusy(false);
    }
  };

  if (txHash && state === 'solved') return <p>Done. The USDC reaches Base within minutes.</p>;
  if (txHash && state === 'failed') return <p>The swap failed. Your BTC will be sent back.</p>;
  if (txHash) return <p>BTC sent. The swap takes 10 to 60 minutes. You can close this page.</p>;
  return (
    <>
      {!saved && (
        <p>{quotedUsdc ? `You get about ${(Number(quotedUsdc) / 1e6).toFixed(2)} USDC` : 'No quote available yet'}</p>
      )}
      <button type="button" disabled={busy || (!saved && (!walletProvider || !quotedUsdc))} onClick={onClick}>
        {saved ? 'Try again' : 'Swap BTC to USDC'}
      </button>
      <p>{error}</p>
    </>
  );
}
// #endregion react
