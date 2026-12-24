# MPC Bitcoin

Native BTC from the user's own address, with `ChainKeys.BITCOIN_MPC_MAINNET`. No sign-in, no trading wallet, no approval.

Docs: [quickstart](https://docs.sodax.com/bitcoin/quickstart), [Bitcoin guide](https://docs.sodax.com/developers/how-to/bitcoin-integration). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Rules

- **DO** offer BTC swaps only when `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` lists BTC. Until then the SDK refuses the swap before signing.
- **DO** give a swap from BTC a deadline in hours: `getSwapDeadline(7_200n)`. A deposit waits for one Bitcoin confirmation, about 10 minutes and sometimes an hour, so the usual 5 minutes expires first.
- **DO** show the user a quote before they can swap.
- **DO** save that an attempt started before the wallet opens, and save the transaction hash as soon as the BTC is sent.
- **DO** set `allowPartialFill: false`. Limit orders and `cancelIntent` are refused from Bitcoin.
- **DO** tell users not to pay from an address that holds inscriptions. The SDK cannot recognise all of them.
- **DO NOT** send a deposit again after an error or a timeout. Resume it with the same hash.
- **DO NOT** subtract the 2,000 sat payout fee from a swap quote: the quote already has it taken off. It does come off a bridge, withdraw, borrow or refund.
- **DO NOT** use `ChainKeys.BITCOIN_MAINNET`, a sign-in or a trading wallet in new code. That is the deprecated Bound path.
- **DO NOT** use `swap()`, `bridge()`, `supply()` or `repay()` from BTC in an app or script that can stop midway. They return the hash only after the wait. Use the flows below.

## Swap from BTC

Call `swapBtcToUsdc` to start a swap. After any error or restart, call it again with the same `store`: it resumes the saved swap and never pays twice.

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
  if (!quotedUsdc) throw new Error('Get a quote first');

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
  quotedUsdc?: bigint; // the quote the user saw; not needed to resume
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
```

| Result | What to do |
| --- | --- |
| `solved` | Done. The saved swap is cleared |
| `pending` | Call it again. It keeps waiting for the same swap |
| `failed` | The swap expired. [Refund it](#refund-an-expired-swap-from-btc), and call `store.clear()` only once the refund has returned its transaction. Until then, no new swap can start |
| Throws `Interrupted while signing` | Check the wallet for a new BTC transaction. If there is one, save its ID as `txHash` and call again. If not, call `store.clear()` |
| Throws anything else | Call it again. If a hash was saved, it resumes; if nothing was sent, it starts over |

Saved as `swap-btc.ts`, it runs from a script (`script.mts`):

```ts
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { btcQuoteRequest, swapBtcToUsdc } from './swap-btc.js';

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

const sodax = new Sodax();
const amount = 100_000n; // sats

async function getQuote() {
  const request = btcQuoteRequest(sodax, amount);
  if (!request) throw new Error('BTC to USDC swaps are not live yet');
  const quote = await sodax.swaps.getQuote(request);
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);
  console.log(`About ${Number(quote.value.quoted_amount) / 1e6} USDC`);
  return quote.value.quoted_amount;
}

const quotedUsdc = store.load() ? undefined : await getQuote(); // a saved swap needs no quote
const state = await swapBtcToUsdc({ sodax, walletProvider, amount, recipient: RECIPIENT, quotedUsdc }, store);
console.log(state); // 'solved', 'failed' or 'pending'
```

**Unsigned (`raw: true`) deposits:** `createIntent` returns a payment description (`to`, `value` and the memo in `data`), not a PSBT. Prefer the signed flow above with your own `IBitcoinWalletProvider`.

## Swap to BTC

Two steps: send the tokens, then finish the swap. Do not use `swapWithApproval()` in an app that can stop midway: it returns the hash only at the end.

**1. Send.** This pays with USDC on Base, and asks for the approval when it is needed:

```ts
import { ChainKeys, type CreateIntentParams, type IEvmWalletProvider, type Sodax } from '@sodax/sdk';

/** Sends the USDC and returns the transaction hash. */
async function sendUsdcForBtc(
  sodax: Sodax,
  walletProvider: IEvmWalletProvider, // the user's Base wallet
  bitcoinAddress: string,
  minOutputAmount: bigint, // from a quote, less slippage
) {
  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BASE_MAINNET).find(t => t.symbol === 'USDC');
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET).find(t => t.symbol === 'BTC');
  if (!usdc || !btc) throw new Error('USDC to BTC swaps are not live yet');

  const deadline = await sodax.swaps.getSwapDeadline(1_800n); // 30 minutes, leaves time to approve and resume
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
  // An error that carries a hash means the USDC may have been sent, so keep going with that hash.
  const srcTxHash = created.ok ? created.value.tx : created.error.context?.srcTxHash;
  if (!srcTxHash) throw created.ok ? new Error('No transaction hash') : created.error;
  return srcTxHash;
}
```

**Save the returned hash and the Bitcoin address right away.** While a swap is saved, do not send another one: go to step 2. If the app stopped while the wallet was open, check the wallet's history before sending again.

**2. Finish.** Call `finishSwapToBtc` with the saved values, also after a restart. It tells the solver to fill the swap, and returns the Bitcoin transaction. If it throws or returns `'pending'`, call it again:

```ts
import { ChainKeys, encodeRecipient, isFillEvent, summarizeSwapStatus, type Sodax } from '@sodax/sdk';

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

/** 'pending', 'failed', or the Bitcoin transaction once the swap is filled. */
async function readBtcPayout(sodax: Sodax, srcTxHash: string, bitcoinAddress: string) {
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

  // The solver normally starts the payout. This also requests it, and waits for it.
  const payout = await sodax.swaps.waitForIntentDelivery({
    chainId: ChainKeys.BITCOIN_MPC_MAINNET,
    fillTxHash: fill,
    recipient: encodeRecipient(ChainKeys.BITCOIN_MPC_MAINNET, bitcoinAddress),
  });
  if (!payout.ok) throw payout.error;
  return payout.value.dstTxHash;
}

async function finishSwapToBtc(sodax: Sodax, srcTxHash: string, bitcoinAddress: string) {
  const known = await readBtcPayout(sodax, srcTxHash, bitcoinAddress);
  if (known !== 'pending') return known;

  const settled = await sodax.spoke.settle({
    chainKey: ChainKeys.BASE_MAINNET,
    tx: srcTxHash,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused from Base
  });
  if (!settled.ok) throw settled.error.cause;
  const hubTxHash = settled.value.dstChainTxHash;
  if (!isHex(hubTxHash)) throw new Error('Invalid hub transaction hash');
  const posted = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
  if (!posted.ok) throw posted.error;

  for (let i = 0; i < 120; i++) {
    const result = await readBtcPayout(sodax, srcTxHash, bitcoinAddress);
    if (result !== 'pending') return result;
    await new Promise(resolve => setTimeout(resolve, 15_000));
  }
  return 'pending';
}
```

`'failed'` means the swap expired or was cancelled. No BTC is paid, and the USDC goes back to the address that paid it. Clear the saved swap on `'failed'` or once you have the Bitcoin transaction.

From another chain, change the chain and token, and pass the `relayData` that `createIntent` returned to `settle`: save it with the hash.

## Refund an expired swap from BTC

SODAX cancels an expired swap, but the BTC goes back only when the app asks for it. Call it only after `swapBtcToUsdc` returned `'failed'`: that call also makes sure the deposit reached SODAX. It returns `undefined` until SODAX has cancelled the swap, so try again later. Safe to repeat: the refund is paid once.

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

1. The transaction hash is in durable storage before any `settle` call.
2. No error path sends a deposit again while a hash or tracking ID exists.
3. Every swap from BTC has a deadline in hours, not 5 minutes.
4. `BITCOIN_MAINNET` and `radfi` do not appear in new code.
