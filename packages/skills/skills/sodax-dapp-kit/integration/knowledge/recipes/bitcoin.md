# Recipe: Bitcoin (MPC)

Complete React code for swaps from and to native BTC. Rules, limits and the other actions: [`../features/bitcoin.md`](../features/bitcoin.md).

Docs: [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration), [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api) (a server or another language), [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Swap from BTC

One button that sends the BTC, submits the swap to SODAX, and follows it. After a reload it picks up the saved swap. Do not use `useSwap` here: it waits for Bitcoin in the browser and stops if the page closes.

```tsx
import { useDetailedStatus, useQuote, useSodaxContext } from '@sodax/dapp-kit';
import { useEffect, useState } from 'react';
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';
import type { CreateIntentParams, IBitcoinWalletProvider, Sodax, SolverIntentQuoteRequest } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;

/** The quote to show before the swap. Undefined while BTC is not in the swap list. */
export function btcQuoteRequest(sodax: Sodax, amount: bigint) {
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(BITCOIN).find(t => t.symbol === 'BTC');
  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(BASE).find(t => t.symbol === 'USDC');
  if (!btc || !usdc) return undefined;
  return {
    token_src: btc.address,
    token_dst: usdc.address,
    token_src_blockchain_id: BITCOIN,
    token_dst_blockchain_id: BASE,
    amount,
    quote_type: 'exact_input',
  } satisfies SolverIntentQuoteRequest;
}

async function prepareSwap({ sodax, walletProvider, amount, recipient, quotedUsdc }: SwapInput) {
  const route = btcQuoteRequest(sodax, amount);
  if (!route) throw new Error('BTC to USDC swaps are not live yet');

  const deadline = await sodax.swaps.getSwapDeadline(7_200n); // 2 hours
  if (!deadline.ok) throw deadline.error;

  return {
    srcChainKey: BITCOIN,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: route.token_src,
    inputAmount: amount,
    dstChainKey: BASE,
    dstAddress: recipient,
    outputToken: route.token_dst,
    minOutputAmount: (quotedUsdc * 98n) / 100n, // 2% slippage
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;
}

export type SavedSwap = { txHash?: string; submission?: string };
export type SwapStore = {
  load: () => SavedSwap | undefined;
  save: (swap: SavedSwap) => void;
  clear: () => void;
};
export type SwapInput = {
  sodax: Sodax;
  walletProvider: IBitcoinWalletProvider;
  amount: bigint; // sats
  recipient: string; // the user's address on Base
  quotedUsdc: bigint; // the quote the user saw
};

/** Asks the user to sign, sends the BTC, and saves what the server needs. */
export async function sendBtc(input: SwapInput, store: SwapStore) {
  if (store.load()) throw new Error('Finish the saved swap first');
  const params = await prepareSwap(input);

  store.save({}); // before the wallet opens
  const created = await input.sodax.swaps.createIntent<typeof BITCOIN, false>({
    params,
    walletProvider: input.walletProvider,
  });
  if (!created.ok) {
    // An error that carries a hash means the BTC may have been sent. Without one, nothing was sent.
    const txHash = created.error.context?.srcTxHash;
    if (txHash) store.save({ txHash });
    else store.clear();
    throw created.error;
  }

  const { tx, intent, relayData } = created.value;
  const submission = {
    txHash: tx,
    srcChainKey: BITCOIN,
    walletAddress: params.srcAddress,
    intent,
    relayData: relayData.payload,
  };
  store.save({
    txHash: tx,
    submission: JSON.stringify(submission, (_, value) => (typeof value === 'bigint' ? value.toString() : value)),
  });
}

/** Hands the saved swap to SODAX and returns its transaction hash. Safe to repeat. */
export async function submitSwap(sodax: Sodax, store: SwapStore) {
  const { txHash, submission } = store.load() ?? {};
  if (!txHash) throw new Error('Interrupted while signing. Check the wallet for a new BTC transaction.');
  if (!submission) throw new Error('The BTC may have been sent. Finish this swap with finishSwap.');

  const submitted = await sodax.api.swaps.submitTx(JSON.parse(submission));
  if (!submitted.ok) throw submitted.error;
  if (!submitted.value.success) throw new Error(submitted.value.data.message);
  return txHash;
}

/** 'pending', 'solved' or 'failed'. */
export async function getSwapState(sodax: Sodax, srcTxHash: string) {
  const status = await sodax.swaps.getDetailedStatus({ srcChainKey: BITCOIN, srcTxHash });
  return status.ok ? summarizeSwapStatus(status.value).state : 'pending';
}

const AMOUNT = 100_000n; // sats
const KEY = 'btc-swap';
const store: SwapStore = {
  load: () => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined,
  save: swap => localStorage.setItem(KEY, JSON.stringify(swap)),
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
```

Get `walletProvider` from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`. Adapt the token pair, amount and slippage. The component shows the quote before the user can swap: keep that.

What to do with each result. The component already clears the saved swap when it ends:

| Result | What to do |
| --- | --- |
| `solved` | Done. Call `store.clear()` |
| `pending` | Nothing. Check again later |
| `failed` | Nothing to do: SODAX sends the BTC back, less a 2,000 sat fee. Call `store.clear()` |
| Throws `Interrupted while signing` | Check the wallet for a new BTC transaction. If there is one, [finish the swap yourself](#finish-a-swap-yourself) with its ID. If not, call `store.clear()` |
| Throws `The BTC may have been sent`, or submitting keeps failing | [Finish the swap yourself](#finish-a-swap-yourself) with the saved `txHash` |
| Throws anything else | Try again. If a swap is saved, only call `submitSwap` |

For several users in one browser, use one storage key per Bitcoin address.

## Swap to BTC

The same steps: send, save, submit, check. This pays with USDC on Base, and asks for the approval when it is needed:

```ts
import { ChainKeys, type CreateIntentParams, type IEvmWalletProvider, type Sodax } from '@sodax/sdk';

/** Sends the USDC and returns what submitTx needs. */
async function sendUsdcForBtc(
  sodax: Sodax,
  walletProvider: IEvmWalletProvider, // the user's Base wallet
  bitcoinAddress: string,
  minOutputAmount: bigint, // from a quote, less slippage
) {
  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BASE_MAINNET).find(t => t.symbol === 'USDC');
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET).find(t => t.symbol === 'BTC');
  if (!usdc || !btc) throw new Error('USDC to BTC swaps are not live yet');

  const deadline = await sodax.swaps.getSwapDeadline(1_800n); // 30 minutes, leaves time to approve
  if (!deadline.ok) throw deadline.error;

  const params = {
    srcChainKey: ChainKeys.BASE_MAINNET,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: usdc.address,
    inputAmount: 100_000_000n, // 100 USDC
    dstChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
    dstAddress: bitcoinAddress, // any standard address type
    outputToken: btc.address,
    minOutputAmount,
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;

  const ready = await sodax.swaps.isAllowanceValid({ params, walletProvider });
  if (!ready.ok) throw ready.error;
  if (!ready.value) {
    const approval = await sodax.swaps.approve<typeof ChainKeys.BASE_MAINNET, false>({ params, walletProvider });
    if (!approval.ok) throw approval.error;
    const receipt = await walletProvider.waitForTransactionReceipt(approval.value);
    if (receipt.status !== 'success') throw new Error('The approval failed');
  }

  const created = await sodax.swaps.createIntent<typeof ChainKeys.BASE_MAINNET, false>({ params, walletProvider });
  // On INTENT_CREATION_FAILED the USDC may have been sent. Look in the wallet before you send again; if it was, finish that swap yourself with its hash.
  if (!created.ok) throw created.error;
  const { tx, intent, relayData } = created.value;
  return {
    txHash: tx,
    srcChainKey: params.srcChainKey,
    walletAddress: params.srcAddress,
    intent,
    relayData: relayData.payload,
  };
}
```

**Save the returned object right away**, with its `bigint` values as strings, as `sendBtc` does. While a swap is saved, do not send another one. Then submit it:

```ts
// @ai-snippets-skip
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';

const submitted = await sodax.api.swaps.submitTx(submission); // safe to repeat
if (!submitted.ok) throw submitted.error;

// Later, as often as you like:
const status = await sodax.swaps.getDetailedStatus({
  srcChainKey: ChainKeys.BASE_MAINNET,
  srcTxHash: submission.txHash,
});
const state = status.ok ? summarizeSwapStatus(status.value).state : 'pending';
```

`'solved'` means the swap is filled and the BTC is on its way. `'failed'` means it expired or was cancelled, and the USDC goes back to the address that paid it.

## Finish a swap yourself

Only when submitting keeps failing, or when there is a transaction hash but no saved `submission`. This does the server's work in the app, so the app must stay open: from Bitcoin it can take an hour. If it throws, call it again with the same hash: it never sends funds again. Then check the status as usual.

```ts
import { ChainKeys, type Sodax } from '@sodax/sdk';

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

async function finishSwap(
  sodax: Sodax,
  chainKey: typeof ChainKeys.BITCOIN_MPC_MAINNET | typeof ChainKeys.BASE_MAINNET, // where the user paid
  txHash: string,
) {
  // Brings the deposit to SODAX. After the deadline this is what gets it refunded.
  const settled = await sodax.spoke.settle({
    chainKey,
    tx: txHash,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused from Bitcoin and Base
  });
  if (!settled.ok) throw settled.error.cause;
  const hubTxHash = settled.value.dstChainTxHash;
  if (!isHex(hubTxHash)) throw new Error('Invalid hub transaction hash');

  // Asks the solver to fill the swap.
  const posted = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
  if (!posted.ok) throw posted.error;
}
```
