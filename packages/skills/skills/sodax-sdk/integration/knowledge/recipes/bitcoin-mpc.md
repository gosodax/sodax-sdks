# MPC Bitcoin

A server or script with a SODAX API key, or a server that only asks the browser to sign: use [`bitcoin-swaps-api.md`](bitcoin-swaps-api.md) instead.

Native BTC from the user's own address, with `ChainKeys.BITCOIN_MPC_MAINNET`. No sign-in, no trading wallet, no approval.

Docs: [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration), [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api) (a server or another language), [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Rules

- **DO** offer BTC swaps only when `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` lists BTC. It does not today: the Swaps API does not support Bitcoin yet, and the SDK refuses the swap before signing. You can write the code now; tell the user it is not live.
- **DO** give a swap from BTC a deadline in hours: `getSwapDeadline(7_200n)`. A deposit waits for one Bitcoin confirmation, about 10 minutes and sometimes an hour, so the usual 5 minutes expires first.
- **DO** show the user a quote before they can swap.
- **DO** save that an attempt started before the wallet opens, and save the result as soon as the BTC is sent.
- **DO** hand a sent swap to SODAX with `sodax.api.swaps.submitTx`. SODAX finishes it, so the user can close the page. Submitting is safe to repeat.
- **DO** set a SODAX API key before any BTC is sent. Without one submitting fails with a 401. Keep it on a server: a browser app sends its calls through [its own proxy](https://docs.sodax.com/developers/how-to/api-key-good-practices).
- **DO** set `allowPartialFill: false`. Limit orders and `cancelIntent` are refused from Bitcoin.
- **DO** tell users not to pay from an address that holds inscriptions. The SDK cannot recognise all of them.
- **DO NOT** send a deposit again after an error or a timeout. Submit the saved swap again, or for other actions resume with the same ID.
- **DO NOT** subtract the 2,000 sat payout fee from a swap quote: the quote already has it taken off. It does come off a bridge, withdraw, borrow or refund.
- **DO NOT** use `ChainKeys.BITCOIN_MAINNET`, a sign-in or a trading wallet in new code. That is the deprecated Bound path.
- **DO NOT** use `swap()`, `bridge()`, `supply()` or `repay()` from BTC in an app or script that can stop midway. They wait for Bitcoin in the app and stop if it closes. Use the flows below.

## Swap from BTC

Call `sendBtc` once, then `submitSwap`, then read `getSwapState` whenever you like. After an error or a restart, call only `submitSwap` again.

```ts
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
```

| Result | What to do |
| --- | --- |
| `solved` | Done. Call `store.clear()` |
| `pending` | Nothing. Check again later |
| `failed` | Nothing to do: SODAX sends the BTC back, less a 2,000 sat fee. Call `store.clear()` |
| Throws `Interrupted while signing` | Check the wallet for a new BTC transaction. If there is one, [finish the swap yourself](#finish-a-swap-yourself) with its ID. If not, call `store.clear()` |
| Throws `The BTC may have been sent`, or submitting keeps failing | [Finish the swap yourself](#finish-a-swap-yourself) with the saved `txHash` |
| Throws anything else | Try again. If a swap is saved, only call `submitSwap` |

Saved as `swap-btc.ts`, it runs from a script (`script.mts`):

```ts
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { btcQuoteRequest, getSwapState, sendBtc, submitSwap } from './swap-btc.js';

const { BTC_PRIVATE_KEY, RECIPIENT } = process.env;
if (!BTC_PRIVATE_KEY || !RECIPIENT) throw new Error('Set BTC_PRIVATE_KEY and RECIPIENT');

const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: `0x${BTC_PRIVATE_KEY.replace(/^0x/, '')}`, // hex
  network: 'MAINNET', // pays from the key's bc1q… address
});

const file = 'btc-swap.json';
const store = {
  load: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined),
  save: (swap: object) => writeFileSync(file, JSON.stringify(swap)),
  clear: () => rmSync(file, { force: true }),
};

const sodax = new Sodax({ apiKey: process.env.SODAX_API_KEY });
const amount = 100_000n; // sats

async function getQuote() {
  const request = btcQuoteRequest(sodax, amount);
  if (!request) throw new Error('BTC to USDC swaps are not live yet');
  const quote = await sodax.swaps.getQuote(request);
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);
  console.log(`About ${Number(quote.value.quoted_amount) / 1e6} USDC`);
  return quote.value.quoted_amount;
}

if (!store.load()) {
  await sendBtc({ sodax, walletProvider, amount, recipient: RECIPIENT, quotedUsdc: await getQuote() }, store);
}
const txHash = await submitSwap(sodax, store);
console.log(`Submitted ${txHash}. You can stop here, and run this again to check.`);

let state = await getSwapState(sodax, txHash);
while (state === 'pending') {
  await new Promise(resolve => setTimeout(resolve, 30_000));
  state = await getSwapState(sodax, txHash);
}
store.clear();
console.log(state); // 'solved' or 'failed'
```

**Unsigned (`raw: true`) deposits:** `createIntent` returns the unsigned payment in `tx.psbt`. A `bc1p…` sender needs `extras: { srcPublicKey }`. Sign, save and send it as in [`bitcoin-swaps-api.md`](bitcoin-swaps-api.md).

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

## Bridge and money market from BTC

Send, save the ID, then settle.

| Action | Send with | ID | `direction` | `dstChainKey` |
| --- | --- | --- | --- | --- |
| Bridge | `createBridgeIntent` | `srcTxHash` | `'inbound'` | The original destination |
| Supply, repay | `createSupplyIntent`, `createRepayIntent` | `srcTxHash` | `'inbound'` | Leave out |
| Withdraw, borrow | `createWithdrawIntent`, `createBorrowIntent` | `trackingId` | `'outbound'` | The chain that receives the payout |

On success the ID is `value.tx`. On an error, read the ID in the table from `error.context`: if it is there, funds may have moved, so continue with it. If it is not, nothing was sent. Then settle, and repeat only this call after a failure:

```ts
const settled = await sodax.spoke.settle({
  chainKey: ChainKeys.BITCOIN_MPC_MAINNET,
  tx: id,
  direction: 'inbound', // see the table; add dstChainKey where it says so
  relayData: { address: '0x', payload: '0x' }, // unused from MPC Bitcoin
});
if (!settled.ok) throw settled.error.cause;
```

`mpc-relay: withdrawal … failed` is final, so repeating does not help: contact SODAX with the ID. Check the money market's tokens with `sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)`. Staking, concentrated liquidity and leverage yield do not support MPC Bitcoin as a source yet.

## Limits

| | |
| --- | --- |
| Smallest deposit | 546 sat, plus the miner fee |
| Smallest payout to Bitcoin | 2,546 sat before the 2,000 sat relay fee |
| Smallest swap from Bitcoin, after the partner fee | 2,546 sat, because a refund is a payout too |
| Can pay from | `1…`, `bc1q…` (native SegWit), `bc1p…`. `3…` and P2WSH are refused |

Pre-check a payout with `getUnmetMpcPayoutMinimum({ token, amount })`. A smaller one is refused with `VALIDATION_FAILED` and `context.reason: 'mpc-payout-below-minimum'`.

## Verification

1. The sent swap is in durable storage before `submitTx` or `settle` is called.
2. No error path sends a deposit again while a hash or tracking ID exists.
3. Every swap from BTC has a deadline in hours, not 5 minutes.
4. `BITCOIN_MAINNET` and `radfi` do not appear in new code.
