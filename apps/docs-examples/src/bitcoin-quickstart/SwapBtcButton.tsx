// #region react
import { useQuote, useSodaxContext } from '@sodax/dapp-kit';
import type { IBitcoinWalletProvider } from '@sodax/sdk';
import { useEffect, useState } from 'react';
import { btcQuoteRequest, swapBtcToUsdc } from './swap-btc';

const AMOUNT = 100_000n; // sats
const KEY = 'btc-swap';
const store = {
  load: () => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined,
  save: (swap: object) => localStorage.setItem(KEY, JSON.stringify(swap)),
  clear: () => localStorage.removeItem(KEY),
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
  const [message, setMessage] = useState('');

  useEffect(() => setSaved(Boolean(store.load())), []);

  // Refreshes every few seconds until the swap starts.
  const payload = busy || saved ? undefined : btcQuoteRequest(sodax, AMOUNT);
  const { data: quote } = useQuote({ params: { payload } });
  const quotedUsdc = payload && quote?.ok ? quote.value.quoted_amount : undefined;

  const onClick = async () => {
    if (!walletProvider) return;
    setBusy(true);
    setMessage('Waiting for Bitcoin. This can take an hour.');
    try {
      setMessage(await swapBtcToUsdc({ sodax, walletProvider, amount: AMOUNT, recipient, quotedUsdc }, store));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Something went wrong');
    } finally {
      setSaved(Boolean(store.load()));
      setBusy(false);
    }
  };

  return (
    <>
      {!busy && !saved && (
        <p>{quotedUsdc ? `You get about ${(Number(quotedUsdc) / 1e6).toFixed(2)} USDC` : 'No quote available yet'}</p>
      )}
      <button type="button" disabled={!walletProvider || busy || (!saved && !quotedUsdc)} onClick={onClick}>
        {saved ? 'Resume swap' : 'Swap BTC to USDC'}
      </button>
      <p>{message}</p>
    </>
  );
}
// #endregion react
