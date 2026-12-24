# Recipe: Bitcoin (MPC)

Complete React code for swaps from and to native BTC. Rules, limits and the other actions: [`../features/bitcoin.md`](../features/bitcoin.md).

Docs: [quickstart](https://docs.sodax.com/bitcoin/quickstart), [Bitcoin guide](https://docs.sodax.com/developers/how-to/bitcoin-integration). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Swap from BTC

One button that starts a swap, or resumes the saved one after a reload. It uses `sodax` from `useSodaxContext` and not `useSwap`, because `useSwap` returns the hash only after the Bitcoin confirmation: a closed tab would lose it.

```tsx
import { useSodaxContext } from '@sodax/dapp-kit';
import { useEffect, useState } from 'react';
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';
import type { CreateIntentParams, IBitcoinWalletProvider, Sodax } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;

async function prepareSwap({ sodax, walletProvider, amount, recipient }: SwapInput) {
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(BITCOIN).find(t => t.symbol === 'BTC');
  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(BASE).find(t => t.symbol === 'USDC');
  if (!btc || !usdc) throw new Error('BTC to USDC swaps are not live yet');

  const quote = await sodax.swaps.getQuote({
    token_src: btc.address,
    token_dst: usdc.address,
    token_src_blockchain_id: BITCOIN,
    token_dst_blockchain_id: BASE,
    amount,
    quote_type: 'exact_input',
  });
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);

  const deadline = await sodax.swaps.getSwapDeadline(7_200n); // 2 hours
  if (!deadline.ok) throw deadline.error;

  return {
    srcChainKey: BITCOIN,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: btc.address,
    inputAmount: amount,
    dstChainKey: BASE,
    dstAddress: recipient,
    outputToken: usdc.address,
    minOutputAmount: (quote.value.quoted_amount * 98n) / 100n, // 2% slippage
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;
}

export type SavedSwap = { deadline: string; txHash?: string };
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
};

async function sendBtc(input: SwapInput, store: SwapStore): Promise<SavedSwap> {
  const params = await prepareSwap(input);
  const deadline = params.deadline.toString();

  store.save({ deadline }); // before the wallet signs
  const created = await input.sodax.swaps.createIntent<typeof BITCOIN, false>({
    params,
    walletProvider: input.walletProvider,
  });

  // An error that carries a hash means the BTC may have been sent, so keep going with that hash.
  const txHash = created.ok ? created.value.tx : created.error.context?.srcTxHash;
  if (txHash) {
    store.save({ deadline, txHash });
    return { deadline, txHash };
  }
  store.clear(); // nothing was sent
  throw created.ok ? new Error('No transaction hash') : created.error;
}

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

async function readState(sodax: Sodax, srcTxHash: string) {
  const status = await sodax.swaps.getDetailedStatus({ srcChainKey: BITCOIN, srcTxHash });
  return status.ok ? summarizeSwapStatus(status.value).state : 'pending';
}

async function finishSwap(sodax: Sodax, txHash: string, deadline: bigint) {
  // Wait for the Bitcoin confirmation: about 10 minutes, sometimes an hour.
  const settled = await sodax.spoke.settle({
    chainKey: BITCOIN,
    tx: txHash,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused for Bitcoin
  });
  if (!settled.ok) throw settled.error.cause;
  const hubTxHash = settled.value.dstChainTxHash;
  if (!isHex(hubTxHash)) throw new Error('Invalid hub transaction hash');

  const state = await readState(sodax, txHash);
  if (state !== 'pending') return state;

  // Tell the solver to fill the swap. Past the deadline it is refunded instead.
  const { timestamp } = await sodax.hubProvider.publicClient.getBlock();
  if (timestamp < deadline) {
    const posted = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
    if (!posted.ok) throw posted.error;
  }

  for (let i = 0; i < 120; i++) {
    const state = await readState(sodax, txHash);
    if (state !== 'pending') return state;
    await new Promise(resolve => setTimeout(resolve, 15_000));
  }
  return 'pending';
}

/** Starts a swap, or resumes the saved one. After any error, call it again. */
export async function swapBtcToUsdc(input: SwapInput, store: SwapStore) {
  const { txHash, deadline } = store.load() ?? (await sendBtc(input, store));
  if (!txHash) throw new Error('Interrupted while signing. Check the wallet for a new BTC transaction.');

  const state = await finishSwap(input.sodax, txHash, BigInt(deadline));
  if (state === 'solved') store.clear();
  return state;
}

const KEY = 'btc-swap';
const store: SwapStore = {
  load: () => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined,
  save: swap => localStorage.setItem(KEY, JSON.stringify(swap)),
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
```

Get `walletProvider` from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`. Adapt the token pair, amount and slippage, and show the quote before the user signs.

What to do with each result of `swapBtcToUsdc`:

| Result | What to do |
| --- | --- |
| `solved` | Done. The saved swap is cleared |
| `pending` | Call it again. It keeps waiting for the same swap |
| `failed` | The swap expired. [Refund it](#refund-an-expired-swap-from-btc), and call `store.clear()` only once the refund has returned its transaction. Until then, no new swap can start |
| Throws `Interrupted while signing` | Check the wallet for a new BTC transaction. If there is one, save its ID as `txHash` and call again. If not, call `store.clear()` |
| Throws anything else | Call it again. If a hash was saved, it resumes; if nothing was sent, it starts over |

For several users in one browser, use one storage key per Bitcoin address.

## Swap to BTC

**1. Swap** with the ordinary hook, `useSwapWithApproval`, and these fields:

* `dstChainKey: ChainKeys.BITCOIN_MPC_MAINNET`
* `dstAddress`: the user's Bitcoin address, any standard type
* `outputToken`: the BTC address from `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)`
* `deadline`: from `sodax.swaps.getSwapDeadline()`. The default is fine here, because only deposits **from** Bitcoin are slow. Never `0n`
* `allowPartialFill: false`

Save `intentDeliveryInfo.srcTxHash` from the result. On an error, read `error.context.srcTxHash`: if it is there, the tokens were already sent, so do not swap again. Finish the same swap (from Base here):

```ts
import { ChainKeys, type Sodax } from '@sodax/sdk';

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

async function finishSwapFromBase(sodax: Sodax, srcTxHash: string) {
  const settled = await sodax.spoke.settle({
    chainKey: ChainKeys.BASE_MAINNET,
    tx: srcTxHash,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused from Base
  });
  if (!settled.ok) throw settled.error.cause; // repeat with the same hash
  const hubTxHash = settled.value.dstChainTxHash;
  if (!isHex(hubTxHash)) throw new Error('Invalid hub transaction hash');
  const posted = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
  if (!posted.ok) throw posted.error; // repeat this call only
}
```

**An error with a `batchId` in its context** means the wallet sent the approval and the swap together, and they may still go through. Do not swap again. Resume with the same `params`, which sends nothing new:

```ts
// @ai-snippets-skip
import { ATOMIC_BATCH_UNCONFIRMED } from '@sodax/sdk';

if (!result.ok && result.error.context?.reason === ATOMIC_BATCH_UNCONFIRMED) {
  const { batchId, callCount } = result.error.context; // save both, with params
  const resumed = await swapWithApproval({ // mutateAsyncSafe of useSwapWithApproval
    params,
    walletProvider,
    resumeBatchId: String(batchId),
    resumeBatchCallCount: Number(callCount),
  });
}
```

**2. Wait for the BTC.** The solver normally starts the payout. This also requests it, and returns the Bitcoin transaction. Call it every 15 seconds until it returns something other than `'pending'`. It is safe to repeat. The example swap comes from Base.

```ts
import { ChainKeys, encodeRecipient, isFillEvent, summarizeSwapStatus, type Sodax } from '@sodax/sdk';

async function waitForBtcPayout(sodax: Sodax, srcTxHash: string, bitcoinAddress: string) {
  const status = await sodax.swaps.getDetailedStatus({ srcChainKey: ChainKeys.BASE_MAINNET, srcTxHash });
  if (!status.ok) return 'pending'; // not on the hub yet

  const { state, hubTxHash, fillTxHash } = summarizeSwapStatus(status.value);
  if (state !== 'solved') return state;

  // The status can leave out the fill transaction. Then read it from the swap's record.
  let fill: string | undefined = fillTxHash;
  if (!fill && hubTxHash) {
    const record = await sodax.backendApi.getIntentByTxHash(hubTxHash);
    if (!record.ok) return 'pending';
    fill = record.value.events.filter(isFillEvent).find(e => e.intentState.remainingInput === '0')?.txHash;
  }
  if (!fill) return 'pending';

  const payout = await sodax.swaps.waitForIntentDelivery({
    chainId: ChainKeys.BITCOIN_MPC_MAINNET,
    fillTxHash: fill,
    recipient: encodeRecipient(ChainKeys.BITCOIN_MPC_MAINNET, bitcoinAddress),
  });
  if (!payout.ok) throw payout.error; // call waitForBtcPayout again
  return payout.value.dstTxHash; // the Bitcoin transaction
}
```

`'failed'` means the swap expired or was cancelled. No BTC is paid, and the USDC goes back to the address that paid it.

## Refund an expired swap from BTC

SODAX cancels an expired swap, but the BTC goes back only when the app asks for it. Show a **Refund** button when the state is `'failed'`. Call it only after `swapBtcToUsdc` returned `'failed'`: that call also makes sure the deposit reached SODAX. It returns `undefined` until SODAX has cancelled the swap, so try again later. Safe to repeat: the refund is paid once.

```ts
import { ChainKeys, summarizeSwapStatus, type Sodax } from '@sodax/sdk';

const isCancelEvent = (event: unknown): event is { txHash: string } =>
  typeof event === 'object' &&
  event !== null &&
  'eventType' in event &&
  event.eventType === 'intent-cancelled' &&
  'txHash' in event &&
  typeof event.txHash === 'string';

/** Returns the refund's Bitcoin transaction, or undefined if the swap is not cancelled yet. */
async function refundBtc(sodax: Sodax, srcTxHash: string) {
  const chainKey = ChainKeys.BITCOIN_MPC_MAINNET;
  const status = await sodax.swaps.getDetailedStatus({ srcChainKey: chainKey, srcTxHash });
  if (!status.ok) throw status.error;
  const { state, hubTxHash } = summarizeSwapStatus(status.value);
  if (state !== 'failed' || !hubTxHash) return undefined;

  const record = await sodax.backendApi.getIntentByTxHash(hubTxHash);
  if (!record.ok) throw record.error;
  const cancel = record.value.events.find(isCancelEvent);
  if (!cancel) return undefined;

  const refund = await sodax.spoke.settleHubRelease(cancel.txHash, chainKey);
  if (!refund.ok) throw refund.error.cause; // call refundBtc again
  return refund.value.dstChainTxHash;
}
```
