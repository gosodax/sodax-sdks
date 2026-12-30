# Recipe: Bitcoin (MPC)

Complete React code for swaps from and to native BTC. Rules, limits and the other actions: [`../features/bitcoin.md`](../features/bitcoin.md).

Docs: [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration), [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api) (a server or another language), [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Swap from BTC

One button that pays with BTC, submits the swap to SODAX, and follows it. `useBitcoinPayment` checks that the payment only pays SODAX, asks the user to sign, and saves the payment in `localStorage` before sending it, so a reload or another try sends that same payment and the user never pays twice. Do not use `useSwap` here: it waits for Bitcoin in the browser and stops if the page closes.

`swap-btc.ts`:

<!-- example: bitcoin-sdk-swap/swap-btc.ts#swap -->
```ts
import {
  ChainKeys,
  DETAILED_STATUS_NOT_DELIVERED,
  type IBitcoinWalletProvider,
  type Sodax,
  type SolverIntentQuoteRequest,
  SolverIntentStatusCode,
  type SpokeChainKey,
  type SubmitTxInputV2,
  summarizeSwapStatus,
} from '@sodax/sdk';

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

export type SwapInput = {
  sodax: Sodax;
  walletProvider: IBitcoinWalletProvider;
  amount: bigint; // sats
  recipient: string; // the user's address on Base
  quotedUsdc: bigint; // the quote the user saw
};

/** Builds the payment for the user to sign, with what SODAX needs to finish the swap. Nothing is sent. */
export async function createBtcSwap({ sodax, walletProvider, amount, recipient, quotedUsdc }: SwapInput) {
  const route = btcQuoteRequest(sodax, amount);
  if (!route) throw new Error('BTC or USDC is not in the swap list');

  // The API answers this only with a valid key, so a missing one stops here, before anything is sent.
  const fromApi = await sodax.api.swaps.getDeadline({ offsetSeconds: 7_200 }); // 2 hours
  if (!fromApi.ok) throw fromApi.error;
  const deadline = BigInt(fromApi.value.deadline);

  const srcAddress = await walletProvider.getWalletAddress();
  const created = await sodax.swaps.createIntent<typeof BITCOIN, true>({
    params: {
      srcChainKey: BITCOIN,
      srcAddress,
      inputToken: route.token_src,
      inputAmount: amount,
      dstChainKey: BASE,
      dstAddress: recipient,
      outputToken: route.token_dst,
      minOutputAmount: (quotedUsdc * 98n) / 100n, // 2% slippage
      deadline,
      allowPartialFill: false, // required for Bitcoin
      data: '0x',
    },
    raw: true, // returns the payment instead of sending it
    extras: { srcPublicKey: await walletProvider.getPublicKey?.() }, // required for bc1p…
  });
  if (!created.ok) throw created.error;

  const { tx, intent, relayData } = created.value;
  const order = { srcChainKey: BITCOIN, walletAddress: srcAddress, intent, relayData: relayData.payload };
  return { psbt: tx.psbt, srcAddress, amount, walletProvider, deadline, order };
}

export type BtcSwapOrder = Awaited<ReturnType<typeof createBtcSwap>>['order'];

/** Hands a sent swap to SODAX. Safe to repeat. */
export async function submitSwap(sodax: Sodax, swap: SubmitTxInputV2) {
  const submitted = await sodax.api.swaps.submitTx(swap);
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
```

`SwapBtcButton.tsx`, which also needs [`finish-swap.ts`](#finish-a-swap-yourself):

<!-- example: bitcoin-sdk-swap/SwapBtcButton.tsx#react -->
```tsx
// @ai-snippets-skip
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
```

Get `walletProvider` from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`. Adapt the token pair, amount and slippage. The component shows the quote before the user can swap: keep that.

What to do with each result. The component already does it:

| Result | What to do |
| --- | --- |
| `solved` | Done. The USDC reaches Base within minutes. Clear the saved payment |
| `pending` | Nothing. Check again later |
| `stopped` | Nobody is working on the swap. Call `resume.mutate()` again. If it stays `stopped`, [finish it yourself](#finish-a-swap-yourself) with its `txHash` |
| `failed` | Keep the saved payment: SODAX sends the BTC back after the 2-hour deadline, less a 2,000 sat fee. If it has not arrived an hour later, [finish the swap yourself](#finish-a-swap-yourself). Clear the payment once the BTC is back |
| Error `Too late to send …` or `Another transaction spent …` | Nothing was paid, and the saved payment was cleared. Start again |
| Error `Bitcoin does not show …` | Look up the `txHash` in a block explorer. If it is there, call `resume.mutate()` later. If it is still not there after the deadline, nothing was paid: clear the saved payment and start again |
| Any other error while `payment` is set | Call `resume.mutate()` again. Never ask for a second payment |

For several users in one browser, use one `storageKey` per Bitcoin address.

## Swap to BTC

This pays with USDC on Base, and asks for the approval when it is needed. The wallet signs and sends in one step, so save that you started before it opens, and save the result right after. Put this next to `swap-btc.ts`:

<!-- example: bitcoin-sdk-swap/swap-to-btc.ts#to-btc -->
```ts
import {
  ChainKeys,
  type CreateIntentParams,
  type IEvmWalletProvider,
  type Sodax,
  type SubmitTxInputV2,
} from '@sodax/sdk';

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
export type SavedUsdcSwap = { txHash?: string; submission?: SubmitTxInputV2 };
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

  // The API answers this only with a valid key, so a missing one stops here, before anything is sent.
  const fromApi = await sodax.api.swaps.getDeadline({ offsetSeconds: 1_800 }); // 30 minutes, leaves time to approve
  if (!fromApi.ok) throw fromApi.error;
  const deadline = BigInt(fromApi.value.deadline);

  const params = {
    srcChainKey: BASE,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: usdc.address,
    inputAmount: amount,
    dstChainKey: BITCOIN,
    dstAddress: recipient,
    outputToken: btc.address,
    minOutputAmount: (quotedSats * 98n) / 100n, // 2% slippage; the quote already has the payout fee taken off
    deadline,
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
  const { tx: txHash, intent, relayData } = created.value;
  const submission = { txHash, srcChainKey: BASE, walletAddress: params.srcAddress, relayData: relayData.payload };
  store.save({ txHash, submission: { ...submission, intent: withoutBigints(intent) } });
}

/** JSON cannot hold a bigint, and `submitTx` takes text as well. */
const withoutBigints = (intent: object) =>
  JSON.parse(JSON.stringify(intent, (_, value) => (typeof value === 'bigint' ? value.toString() : value)));
```

Then call `submitSwap(sodax, submission)` with the saved `submission`. If there is none, the payment was interrupted:

- **There is a `txHash`:** the USDC may have been sent. [Finish the swap yourself](#finish-a-swap-yourself) with that hash.
- **There is no `txHash`:** check the wallet for a new transaction. If there is one, finish the swap with its hash. If there is none, clear the saved swap and start again.

Check with `getSwapState(sodax, txHash, ChainKeys.BASE_MAINNET)`. The results mean the same as above, except that after `solved` the BTC is still on its way, and after `failed` the USDC goes back to the address that paid it.

## Finish a swap yourself

Only when a swap stays `stopped`, when submitting keeps failing, or when there is a transaction hash but no saved `submission`. It does the server's work in the app, so the app must stay open: from Bitcoin it can take an hour. If it throws, call it again with the same hash: it never sends funds again. Then check the status as usual. If it keeps failing, look up the hash in a block explorer. If it is not there, and the paying address still holds its funds, nothing was sent: clear the saved swap and start again.

<!-- example: bitcoin-sdk-swap/finish-swap.ts#finish -->
```ts
import type { ChainKeys, Sodax } from '@sodax/sdk';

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
```
