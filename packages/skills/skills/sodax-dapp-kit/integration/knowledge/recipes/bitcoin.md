# Recipe: Bitcoin

Complete React code for swaps from and to native BTC. Rules, limits and the other actions: [`../features/bitcoin.md`](../features/bitcoin.md).

Docs: [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration), [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api) (a server or another language), [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk). An app that used the v2 trading wallet: [migrate to v3](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATION_V2_TO_V3.md#bitcoin-without-a-trading-wallet).

## Swap from BTC

One button that asks the user to sign, sends the BTC, submits the swap to SODAX, and follows it. It saves the signed payment before sending it, so a reload or another try sends that same payment and the user never pays twice. Do not use `useSwap` here: it waits for Bitcoin in the browser and stops if the page closes.

Save all of it as `swap-btc.tsx`:

```tsx
import { useDetailedStatus, useQuote, useSodaxContext } from '@sodax/dapp-kit';
import { ChainKeys, DETAILED_STATUS_NOT_DELIVERED, SolverIntentStatusCode } from '@sodax/sdk';
import type {
  CreateIntentParams,
  IBitcoinWalletProvider,
  Sodax,
  SolverIntentQuoteRequest,
  SpokeChainKey,
  SubmitTxRequestV2,
} from '@sodax/sdk';
import { useCallback, useEffect, useState } from 'react';
import { readSignedBitcoinTx } from '@sodax/sdk/chains/bitcoin';
import { summarizeSwapStatus } from '@sodax/sdk/features/swaps';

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
  if (!route) throw new Error('BTC or USDC is not in the swap list');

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

/** The signed payment, and what SODAX needs to finish the swap. Safe for JSON. */
export type SavedSwap = { rawTx: string; submission: SubmitTxRequestV2; tried?: boolean; sent?: boolean };
export type SwapStore = {
  load: () => SavedSwap | undefined;
  save: (swap: SavedSwap) => void;
  clear: (txHash: string) => void; // only if this is still the saved swap
};
export type SwapInput = {
  sodax: Sodax;
  walletProvider: IBitcoinWalletProvider;
  amount: bigint; // sats
  recipient: string; // the user's address on Base
  quotedUsdc: bigint; // the quote the user saw
};

/** Asks the user to sign, and saves the signed payment. Nothing is sent yet. */
export async function signBtc(input: SwapInput, store: SwapStore) {
  const { sodax, walletProvider } = input;
  const params = await prepareSwap(input);
  const created = await sodax.swaps.createIntent<typeof BITCOIN, true>({
    params,
    raw: true, // returns the payment instead of sending it
    extras: { srcPublicKey: await walletProvider.getPublicKey?.() }, // required for bc1p…
  });
  if (!created.ok) throw created.error;

  const signed = await walletProvider.signTransaction(created.value.tx.psbt, true);
  const { txHash, rawTx } = await readSignedBitcoinTx(signed);
  if (store.load()) throw new Error('Finish the saved swap first'); // another tab saved one meanwhile
  store.save({ rawTx, submission: toSubmission(params, txHash, created.value) });
}

/** What `submitTx` needs, with bigints as text. */
export function toSubmission(
  { srcChainKey, srcAddress }: CreateIntentParams,
  txHash: string,
  { intent, relayData }: { intent: object; relayData: { payload: string } },
): SubmitTxRequestV2 {
  const submission = { txHash, srcChainKey, walletAddress: srcAddress, intent, relayData: relayData.payload };
  return JSON.parse(JSON.stringify(submission, (_, value) => (typeof value === 'bigint' ? value.toString() : value)));
}

/** Sends the saved payment, unless it was sent before. Safe to repeat: it is always the same payment. */
export async function sendBtc(sodax: Sodax, store: SwapStore) {
  const saved = store.load();
  if (!saved) throw new Error('No saved swap');
  const { txHash, intent } = saved.submission;
  // Another tab may have changed this swap, or saved a newer one.
  const latest = () => {
    const swap = store.load();
    return swap?.submission.txHash === txHash ? swap : undefined;
  };
  const remember = (progress: Pick<SavedSwap, 'tried' | 'sent'>) => {
    const current = latest();
    if (current) store.save({ ...current, ...progress });
  };
  // Bitcoin took it before. A day after the deadline, check again, in case Bitcoin dropped it.
  if (saved.sent && Date.now() / 1000 < Number(intent.deadline) + 86_400) return saved.submission;

  const { rpcUrl } = sodax.config.getChainConfig(BITCOIN); // an Esplora API
  const seen = await fetch(`${rpcUrl}/tx/${txHash}`);
  if (seen.status === 404) {
    if (Number(intent.deadline) < Date.now() / 1000 + 3_600) {
      if (latest()?.tried) throw new Error(`${txHash} may still arrive. Do not pay again yet.`);
      store.clear(txHash);
      throw new Error(`Too late to send ${txHash}. Nothing was paid. Start again.`);
    }
    remember({ tried: true });
    const sent = await fetch(`${rpcUrl}/tx`, { method: 'POST', body: saved.rawTx });
    if (!sent.ok) throw new Error(`Bitcoin did not accept ${txHash}: ${await sent.text()}`);
  } else if (!seen.ok) {
    throw new Error('Cannot read the Bitcoin network');
  }
  remember({ tried: true, sent: true });
  await sodax.spoke.submitMpcDeposit({ chainKey: BITCOIN, txHash }); // so that SODAX expects it
  return saved.submission;
}

/** Hands a sent swap to SODAX. Safe to repeat. */
export async function submitSwap(sodax: Sodax, submission: SubmitTxRequestV2) {
  const submitted = await sodax.api.swaps.submitTx(submission);
  if (!submitted.ok) throw submitted.error;
  if (!submitted.value.success) throw new Error(submitted.value.data.message);
}

/** 'pending', 'solved', 'failed', or 'stopped' when nobody is working on the swap. */
export function toSwapState(status: Awaited<ReturnType<Sodax['swaps']['getDetailedStatus']>>) {
  if (!status.ok) return status.error.context?.reason === DETAILED_STATUS_NOT_DELIVERED ? 'stopped' : 'pending';
  const { source, data } = status.value;
  if (source === 'solver' && data.status === SolverIntentStatusCode.NOT_FOUND) return 'stopped';
  return summarizeSwapStatus(status.value).state;
}

export async function getSwapState(sodax: Sodax, srcTxHash: string, srcChainKey: SpokeChainKey = BITCOIN) {
  return toSwapState(await sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash }));
}

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

/** Does the server's work from the transaction hash alone. Safe to repeat: it never sends funds. */
export async function finishSwap(
  sodax: Sodax,
  srcChainKey: typeof ChainKeys.BITCOIN_MPC_MAINNET | typeof ChainKeys.BASE_MAINNET, // where the user paid
  srcTxHash: string,
) {
  // Brings the deposit to SODAX. After the deadline this is what gets it refunded.
  const settled = await sodax.spoke.settle({
    chainKey: srcChainKey,
    tx: srcTxHash,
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
```

Get `walletProvider` from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`. Adapt the token pair, amount and slippage. The component shows the quote before the user can swap: keep that.

What to do with each result. The component already does it:

| Result | What to do |
| --- | --- |
| `solved` | Done. The USDC reaches Base within minutes. Clear the saved swap |
| `pending` | Nothing. Check again later |
| `stopped` | Nobody is working on the swap. Call `submitSwap` again. If it stays `stopped`, [finish it yourself](#finish-a-swap-yourself) with its `txHash` |
| `failed` | Nothing to do: SODAX sends the BTC back, less a 2,000 sat fee. Clear the saved swap |
| Throws `Too late to send …` | The payment was never sent, and `sendBtc` cleared it. Start again |
| Throws `… may still arrive` | An earlier attempt did not clearly succeed, so paying again could pay twice. The app keeps the saved swap, and someone has to clear it by hand: move all BTC out of the paying address with any wallet, wait for a block to confirm that, and look up the hash in a block explorer again. Only if it is still not there, clear the saved swap |
| Throws anything else | Run `sendBtc` and `submitSwap` again. About an hour after signing, a payment that Bitcoin keeps refusing ends in the row above |

For several users in one browser, use one storage key per Bitcoin address.

## Swap to BTC

This pays with USDC on Base, and asks for the approval when it is needed. The wallet signs and sends in one step, so save that you started before it opens, and save the result right after. Put this next to `swap-btc.tsx`:

```ts
// @ai-snippets-skip
import {
  ChainKeys,
  type CreateIntentParams,
  type IEvmWalletProvider,
  type Sodax,
  type SubmitTxRequestV2,
} from '@sodax/sdk';
import { toSubmission } from './swap-btc';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;

export type SwapToBtcInput = {
  sodax: Sodax;
  walletProvider: IEvmWalletProvider;
  amount: bigint; // USDC, 6 decimals
  recipient: string; // the user's Bitcoin address, any standard type
  quotedSats: bigint; // the quote the user saw
};

/** `{}` while the wallet is open. A wallet here signs and sends in one step, so an error may leave only the hash. */
export type SavedUsdcSwap = { txHash?: string; submission?: SubmitTxRequestV2 };
export type UsdcSwapStore = {
  load: () => SavedUsdcSwap | undefined;
  save: (swap: SavedUsdcSwap) => void;
  clear: () => void;
};

/** Sends USDC from Base, and saves what SODAX needs. */
export async function sendUsdcForBtc(input: SwapToBtcInput, store: UsdcSwapStore) {
  const { sodax, walletProvider, amount, recipient, quotedSats } = input;
  if (store.load()) throw new Error('Finish the saved swap first');

  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(BASE).find(t => t.symbol === 'USDC');
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(BITCOIN).find(t => t.symbol === 'BTC');
  if (!usdc || !btc) throw new Error('USDC or BTC is not in the swap list');

  const deadline = await sodax.swaps.getSwapDeadline(1_800n); // 30 minutes, leaves time to approve
  if (!deadline.ok) throw deadline.error;

  const params = {
    srcChainKey: BASE,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: usdc.address,
    inputAmount: amount,
    dstChainKey: BITCOIN,
    dstAddress: recipient,
    outputToken: btc.address,
    minOutputAmount: (quotedSats * 98n) / 100n, // 2% slippage; the quote already has the payout fee taken off
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;

  const allowed = await sodax.swaps.isAllowanceValid({ params, walletProvider });
  if (!allowed.ok) throw allowed.error;
  if (!allowed.value) {
    const approval = await sodax.swaps.approve<typeof BASE, false>({ params, walletProvider });
    if (!approval.ok) throw approval.error;
    const receipt = await walletProvider.waitForTransactionReceipt(approval.value);
    if (receipt.status !== 'success') throw new Error('The approval failed');
  }

  // Check again right before saving, with no `await` in between, so that two tabs cannot both pay.
  if (store.load()) throw new Error('Finish the saved swap first');
  store.save({}); // before the wallet opens
  const created = await sodax.swaps.createIntent<typeof BASE, false>({ params, walletProvider });
  if (!created.ok) {
    // With this code the USDC may have been sent. Any other error comes before that.
    const { code, context } = created.error;
    if (code === 'INTENT_CREATION_FAILED') store.save({ txHash: context?.srcTxHash });
    else store.clear();
    throw created.error;
  }
  const { tx: txHash } = created.value;
  store.save({ txHash, submission: toSubmission(params, txHash, created.value) });
}
```

Then call `submitSwap(sodax, submission)` with the saved `submission`. If there is none, the payment was interrupted:

- **There is a `txHash`:** the USDC may have been sent. [Finish the swap yourself](#finish-a-swap-yourself) with that hash.
- **There is no `txHash`:** check the wallet for a new transaction. If there is one, finish the swap with its hash. If there is none, clear the saved swap and start again.

Check with `getSwapState(sodax, txHash, ChainKeys.BASE_MAINNET)`. The results mean the same as above, except that after `solved` the BTC is still on its way, and after `failed` the USDC goes back to the address that paid it.

## Finish a swap yourself

Call `finishSwap` from the first code block, but only when a swap stays `stopped`, when submitting keeps failing, or when there is a transaction hash but no saved `submission`. It does the server's work in the app, so the app must stay open: from Bitcoin it can take an hour. If it throws, call it again with the same hash: it never sends funds again. Then check the status as usual. If it keeps failing, look up the hash in a block explorer. If it is not there, do not pay again yet, because the payment may still arrive. If you paid in BTC, cancel it as described for `… may still arrive`.
