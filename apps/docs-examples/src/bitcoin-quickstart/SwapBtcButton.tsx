// #region react
import { useSodaxContext } from '@sodax/dapp-kit';
import type { IBitcoinWalletProvider } from '@sodax/sdk';
import { useEffect, useState } from 'react';
import { swapBtcToUsdc } from './swap-btc';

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
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (store.load()) setMessage('A swap is in progress. Press the button to resume it.');
  }, []);

  const onClick = async () => {
    if (!walletProvider) return;
    setBusy(true);
    setMessage('Waiting for Bitcoin. This can take an hour.');
    try {
      setMessage(await swapBtcToUsdc({ sodax, walletProvider, amount: 100_000n, recipient }, store));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" disabled={!walletProvider || busy} onClick={onClick}>
        Swap BTC to USDC
      </button>
      <p>{message}</p>
    </>
  );
}
// #endregion react
