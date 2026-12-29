# MPC Bitcoin

A server or script with a SODAX API key, or a server that only asks the browser to sign: use [`bitcoin-swaps-api.md`](bitcoin-swaps-api.md) instead.

Native BTC from the user's own address, with `ChainKeys.BITCOIN_MPC_MAINNET`. No sign-in, no trading wallet, no approval.

Docs: [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration), [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api) (a server or another language), [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Rules

- **DO** offer BTC swaps only when `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` lists BTC. It does not today: the Swaps API does not support Bitcoin yet, and the SDK refuses the swap before signing. You can write the code now; tell the user it is not live.
- **DO** give a swap from BTC a 2-hour deadline: `getSwapDeadline(7_200n)`. A deposit waits for one Bitcoin confirmation, about 10 minutes and sometimes an hour, so the usual 5 minutes expires first. The SDK refuses a deadline less than an hour ahead (`VALIDATION_FAILED`, `field: 'deadline'`) before any BTC moves.
- **DO** show the user a quote before they can swap.
- **DO** save the signed payment before you send it. Where the wallet or the SDK signs and sends in one step (a swap from another chain, a bridge, the money market), save that an attempt started before the wallet opens, and save the ID right after.
- **DO** hand a sent swap to SODAX with `sodax.api.swaps.submitTx`. SODAX finishes it, so the user can close the page. Submitting is safe to repeat.
- **DO** hand a sent bridge to SODAX with [`sodax.api.bridge.submitTx`](#hand-a-bridge-to-sodax), and settle it in the app if that is refused.
- **DO** set a SODAX API key before any BTC is sent. Without one submitting fails with a 401. Keep it on a server: a browser app sends its calls through [its own proxy](https://docs.sodax.com/developers/how-to/api-key-good-practices).
- **DO** set `allowPartialFill: false`. Limit orders and `cancelIntent` are refused from Bitcoin.
- **DO** tell users not to pay from an address that holds inscriptions. The SDK cannot recognise all of them.
- **DO NOT** ask for a second payment after an error or a timeout. For a swap, send and submit the saved one again. For other actions, resume with the same ID.
- **DO NOT** subtract the 2,000 sat payout fee from a swap quote: the quote already has it taken off. It does come off a bridge, withdraw, borrow or refund.
- **DO NOT** use `ChainKeys.BITCOIN_MAINNET`, a sign-in or a trading wallet in new code. That is the deprecated Bound path.
- **DO NOT** use `swap()`, `bridge()`, `supply()` or `repay()` from BTC in an app or script that can stop midway. They wait for Bitcoin in the app and stop if it closes. Use the flows below.

## Swap from BTC

Call `signBtc` once: it asks for the signature and saves the signed payment, without sending it. Then call `sendBtc` and `submitSwap`, and read `getSwapState` whenever you like. After an error or a restart, call `sendBtc` and `submitSwap` again: they send that same payment, so the user never pays twice.

```ts
import {
  ChainKeys,
  DETAILED_STATUS_NOT_DELIVERED,
  readSignedBitcoinTx,
  SolverIntentStatusCode,
  summarizeSwapStatus,
} from '@sodax/sdk';
import type {
  CreateIntentParams,
  IBitcoinWalletProvider,
  Sodax,
  SolverIntentQuoteRequest,
  SpokeChainKey,
  SubmitTxRequestV2,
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
export type SavedSwap = { rawTx: string; submission: SubmitTxRequestV2; sent?: boolean };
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

  const { psbt } = created.value.tx;
  const signed = await walletProvider.signTransaction(psbt, true);
  const { txHash, rawTx } = readSignedBitcoinTx(signed, psbt); // throws if the wallet changed the payment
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
  // Bitcoin took it before. A day after the deadline, check again, in case Bitcoin dropped it.
  if (saved.sent && Date.now() / 1000 < Number(intent.deadline) + 86_400) return saved.submission;

  const { rpcUrl } = sodax.config.getChainConfig(BITCOIN); // an Esplora API
  const seen = await fetch(`${rpcUrl}/tx/${txHash}`);
  if (seen.status === 404) {
    if (Number(intent.deadline) < Date.now() / 1000 + 3_600) {
      store.clear(txHash);
      throw new Error(`Too late to send ${txHash}. Start again.`);
    }
    const sent = await fetch(`${rpcUrl}/tx`, { method: 'POST', body: saved.rawTx });
    if (!sent.ok) throw new Error(`Bitcoin did not accept ${txHash}: ${await sent.text()}`);
  } else if (!seen.ok) {
    throw new Error('Cannot read the Bitcoin network');
  }
  // Bitcoin has it. Remember that, unless another tab has saved a newer swap.
  if (store.load()?.submission.txHash === txHash) store.save({ ...saved, sent: true });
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
```

| Result | What to do |
| --- | --- |
| `solved` | Done. The USDC reaches Base within minutes. Clear the saved swap |
| `pending` | Nothing. Check again later |
| `stopped` | Nobody is working on the swap. Call `submitSwap` again. If it stays `stopped`, [finish it yourself](#finish-a-swap-yourself) with its `txHash` |
| `failed` | Nothing to do: SODAX sends the BTC back, less a 2,000 sat fee. Clear the saved swap |
| Throws `Too late to send …` | Bitcoin does not have the payment, and `sendBtc` cleared it. Start again |
| Throws anything else | Run `sendBtc` and `submitSwap` again. A payment that Bitcoin keeps refusing is cleared about an hour after signing |

Saved as `swap-btc.ts`, next to [`finish-swap.ts`](#finish-a-swap-yourself), it runs from a script (`script.mts`):

```ts
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { ChainKeys, Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { finishSwap } from './finish-swap.js';
import { btcQuoteRequest, getSwapState, type SavedSwap, sendBtc, signBtc, submitSwap } from './swap-btc.js';

const { BTC_PRIVATE_KEY, RECIPIENT } = process.env;
if (!BTC_PRIVATE_KEY || !RECIPIENT) throw new Error('Set BTC_PRIVATE_KEY and RECIPIENT');

const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: `0x${BTC_PRIVATE_KEY.replace(/^0x/, '')}`, // hex
  network: 'MAINNET', // pays from the key's bc1q… address
});

const file = 'btc-swap.json';
const store = {
  load: (): SavedSwap | undefined => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined),
  save: (swap: SavedSwap) => writeFileSync(file, JSON.stringify(swap)),
  clear: (txHash: string) => {
    if (store.load()?.submission.txHash === txHash) rmSync(file);
  },
};

const sodax = new Sodax({ apiKey: process.env.SODAX_API_KEY });
const amount = 100_000n; // sats

async function getQuote() {
  const request = btcQuoteRequest(sodax, amount);
  if (!request) throw new Error('BTC or USDC is not in the swap list');
  const quote = await sodax.swaps.getQuote(request);
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);
  console.log(`About ${Number(quote.value.quoted_amount) / 1e6} USDC`);
  return quote.value.quoted_amount;
}

if (!store.load()) {
  await signBtc({ sodax, walletProvider, amount, recipient: RECIPIENT, quotedUsdc: await getQuote() }, store);
}
const submission = await sendBtc(sodax, store);
const { txHash } = submission;
console.log(`Sent ${txHash}. If this stops, run it again: it does not pay twice.`);

await submitSwap(sodax, submission).catch(async error => {
  if ((await getSwapState(sodax, txHash)) !== 'stopped') throw error; // a stopped swap is finished below
});
let state = await getSwapState(sodax, txHash);
while (state === 'pending' || state === 'stopped') {
  if (state === 'stopped') await finishSwap(sodax, ChainKeys.BITCOIN_MPC_MAINNET, txHash);
  await new Promise(resolve => setTimeout(resolve, 30_000));
  state = await getSwapState(sodax, txHash);
}
store.clear(txHash);
console.log(state); // 'solved' or 'failed'
```

## Swap to BTC

This pays with USDC on Base, and asks for the approval when it is needed. The wallet signs and sends in one step, so save that you started before it opens, and save the result right after. Put this next to `swap-btc.ts`:

```ts
import {
  ChainKeys,
  type CreateIntentParams,
  type IEvmWalletProvider,
  type Sodax,
  type SubmitTxRequestV2,
} from '@sodax/sdk';
import { toSubmission } from './swap-btc.js';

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

Only when a swap stays `stopped`, when submitting keeps failing, or when there is a transaction hash but no saved `submission`. This does the server's work in the app, so the app must stay open: from Bitcoin it can take an hour. If it throws, call it again with the same hash: it never sends funds again. Then check the status as usual. If it keeps failing, look up the hash in a block explorer. If it is not there, and the paying address still holds its funds, nothing was sent: clear the saved swap and start again.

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

## Bridge and money market from BTC

Send, save the ID, then settle. A bridge can be [handed to SODAX](#hand-a-bridge-to-sodax) instead of settled in the app.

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

If it settled but nothing changed, or a bridge never settles, the hub may have refused the last step, for example because the vault filled up while the deposit confirmed. The BTC is then in the user's hub wallet: find it and send it back with `sodax.recovery` ([`recovery.md`](../features/recovery.md)), less the 2,000 sat fee.

`mpc-relay: withdrawal … failed` is final, so repeating does not help: contact SODAX with the ID. Check the money market's tokens with `sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)`. Staking, concentrated liquidity and leverage yield do not support MPC Bitcoin as a source yet.

### Hand a bridge to SODAX

A bridge can finish without the app. Save `value.relayData` together with the ID, then submit both. It needs the SODAX API key:

```ts
const submitted = await sodax.api.bridge.submitTx({
  txHash: id,
  srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
  dstChainKey, // required from Bitcoin
  walletAddress: srcAddress,
  relayData, // the whole object from `createBridgeIntent`
});
const accepted = submitted.ok && submitted.value.success;
```

- **Accepted:** SODAX waits for Bitcoin and finishes the bridge, so the user can close the page. Check it with `sodax.api.bridge.getSubmitTxStatus({ txHash: id, srcChainKey })`: `executed` means the funds arrived.
- **Not accepted:** the BTC is already sent, so never bridge again. Submit again, or keep the app open and call `settle` as above. Always build this fallback: the Bridge API can refuse Bitcoin.
- **Status `failed`, or `abandonedAt` is set, or `createBridgeIntent` returned an error with an ID** (it has no `relayData`): call `settle` as above.

## Limits

| | |
| --- | --- |
| Smallest deposit | 546 sat, plus the miner fee |
| Most one address can deposit, for a **Max** button | `await sodax.spoke.bitcoinMpc.getMaxDepositAmount(address)`, in sats, with the miner fee already taken off. `0n` when the address cannot fund a deposit. It leaves out unconfirmed BTC, UTXOs of 1,000 sat or less (10,000 at a `bc1p…` address) and anything beyond the 50 largest UTXOs |
| Balance from `sodax.spoke.getWalletBalances` | What one deposit can spend, miner fee included, not all the BTC held. It is `0n` for a `3…` or P2WSH address, so label it "Spendable", not "Balance" |
| Largest bridge, supply or repay | Set by the hub's BTC vault, which all users share. Read it with `sodax.bridge.getBridgeableAmount(btc, to)`, in the `decimals` it returns. `to` is the destination token, or `SodaTokens.sodaBTC` for a supply or repay. The SDK refuses more before signing |
| Smallest payout to Bitcoin | 2,546 sat before the 2,000 sat relay fee |
| Smallest swap from Bitcoin, after the partner fee | 2,546 sat, because a refund is a payout too |
| Can pay from | `1…`, `bc1q…` (native SegWit), `bc1p…`. `3…` and P2WSH are refused |

Pre-check a payout with `getUnmetMpcPayoutMinimum({ token, amount })`. A smaller one is refused with `VALIDATION_FAILED` and `context.reason: 'mpc-payout-below-minimum'`.

## Verification

1. The signed payment of a swap is in durable storage before it is sent. For other actions, the ID is before `settle` is called.
2. No error path asks for a second payment while a signed payment, a hash or a tracking ID is saved.
3. Every swap from BTC has a 2-hour deadline, not 5 minutes.
4. `BITCOIN_MAINNET` and `radfi` do not appear in new code.
