# Swap from BTC with the Swaps API

For a server or script with a SODAX API key: it builds the swap with `sodax.api.swaps`, and a private key or the user's browser wallet signs. For a browser app that does everything with the SDK, or for a bridge or the money market, use [`bitcoin.md`](bitcoin.md), which also lists the limits. Docs: [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api).

## Rules

- The Swaps API does not support Bitcoin yet: offer BTC only when `getTokensByChain('bitcoin-mpc')` returns it.
- **Save `{ rawTx, submission }` before sending.** After any error, resend that same `rawTx`. Never create a second swap while one is saved.
- A 2-hour deadline, never `'0'`: a deposit can take an hour to confirm. Always `allowPartialFill: false`.
- Pass `srcPublicKey`: a `bc1p…` address needs it, and it is harmless for the others.
- Show the user the quote before they sign. Tell them not to pay from an address that holds inscriptions.

## Which package

`sodax.api.swaps` is the `@sodax/swaps-api` client inside `@sodax/sdk`: same methods, returning `Result<T>`. If the app already uses `@sodax/swaps-api`, keep it: call `new SwapsApi({ baseUrl: 'https://api.sodax.com/v1', apiKey })` and drop `unwrap`, because its methods throw. Either way, `readSignedBitcoinTx` comes from `@sodax/sdk`.

## Code

```ts
// btc-swap.ts
import { ChainKeys, type Result, type Sodax } from '@sodax/sdk';
import { readSignedBitcoinTx } from '@sodax/sdk/chains/bitcoin';

const { BITCOIN_MPC_MAINNET: BITCOIN, BASE_MAINNET: BASE } = ChainKeys;
const BITCOIN_API = 'https://blockstream.info/api';
export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function findToken(sodax: Sodax, chainKey: string, symbol: string) {
  const token = unwrap(await sodax.api.swaps.getTokensByChain(chainKey)).find(t => t.symbol === symbol);
  if (token) return token.address;
  throw new Error(`${symbol} on ${chainKey} is not live yet`);
}

export async function getQuote(sodax: Sodax, sats: number) {
  const [tokenSrc, tokenDst] = [await findToken(sodax, BITCOIN, 'BTC'), await findToken(sodax, BASE, 'USDC')];
  const route = { tokenSrc, tokenSrcChainKey: BITCOIN, tokenDst, tokenDstChainKey: BASE, amount: String(sats) };
  const quote = unwrap(await sodax.api.swaps.getQuote({ ...route, quoteType: 'exact_input' }));
  return { ...route, quotedAmount: quote.quotedAmount };
}

type Quote = Awaited<ReturnType<typeof getQuote>>;
type Payer = { address: string; publicKey?: string };
export async function createSwap(sodax: Sodax, quote: Quote, payer: Payer, recipient: string) {
  const { deadline } = unwrap(await sodax.api.swaps.getDeadline({ offsetSeconds: 7200 })); // 2 hours
  const body = {
    srcChainKey: BITCOIN, srcAddress: payer.address, srcPublicKey: payer.publicKey,
    dstChainKey: BASE, dstAddress: recipient, deadline, allowPartialFill: false,
    inputToken: quote.tokenSrc, inputAmount: quote.amount, outputToken: quote.tokenDst,
    minOutputAmount: String((BigInt(quote.quotedAmount) * 98n) / 100n), // 2% slippage
  };
  const { tx, intent, relayData } = unwrap(await sodax.api.swaps.createIntent(body));
  if (!('psbt' in tx && typeof tx.psbt === 'string')) throw new Error('The API returned no Bitcoin payment');
  const order = { srcChainKey: BITCOIN, walletAddress: payer.address, intent, relayData: relayData.payload };
  return { psbt: tx.psbt, order }; // both are safe for JSON
}

/** What to save. `signed` is what the wallet returned: a raw transaction in hex, or a signed PSBT. */
export async function toSavedSwap(order: Awaited<ReturnType<typeof createSwap>>['order'], signed: string) {
  const { txHash, rawTx } = await readSignedBitcoinTx(signed);
  return { rawTx, submission: { ...order, txHash } };
}
export type SavedSwap = Awaited<ReturnType<typeof toSavedSwap>>;

/** Sends the BTC unless it is already out, then hands the swap to SODAX. Safe to repeat with the same saved swap. */
export async function sendAndSubmit(sodax: Sodax, { rawTx, submission }: SavedSwap) {
  const seen = await fetch(`${BITCOIN_API}/tx/${submission.txHash}`);
  if (seen.status === 404) {
    if (Number(submission.intent.deadline) < Date.now() / 1000 + 3600) throw new Error('Too late to send');
    const sent = await fetch(`${BITCOIN_API}/tx`, { method: 'POST', body: rawTx });
    if (!sent.ok) throw new Error(`Bitcoin did not accept the payment: ${await sent.text()}`);
  } else if (!seen.ok) throw new Error('Cannot read the Bitcoin network');
  const { success, data } = unwrap(await sodax.api.swaps.submitTx(submission)); // no need to wait for a confirmation
  if (!success) throw new Error(data.message);
}
```

Then run the steps in order. With a private key, all of it runs on your server:

```ts
import { Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { createSwap, getQuote, sendAndSubmit, toSavedSwap, unwrap } from './btc-swap';

// The Swaps API client is part of core, so this instance lists nothing.
const sodax = new Sodax({ chains: {}, features: {}, apiKey: process.env.SODAX_API_KEY });
const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey, // `0x` and 64 hex characters, not WIF
  network: 'MAINNET',
  addressType: 'P2WPKH', // bc1q…, or 'P2TR' for bc1p…
});

const payer = { address: await walletProvider.getWalletAddress(), publicKey: await walletProvider.getPublicKey() };
const { psbt, order } = await createSwap(sodax, await getQuote(sodax, 100_000), payer, recipient); // sats
const swap = await toSavedSwap(order, await walletProvider.signTransaction(psbt, true));
await saveSwap(swap); // the app's own storage (a database row); the swap is safe for JSON
await sendAndSubmit(sodax, swap); // after any error, call this again with the saved swap

// Later, about every 30 seconds, until `solved`, `failed` or `abandonedAt`. Ignore `data` when `success` is false.
const { txHash, srcChainKey } = swap.submission;
const { success, data } = unwrap(await sodax.api.swaps.getSubmitTxStatus({ txHash, srcChainKey }));
```

Write `saveSwap` with the storage the app already has. Use a file only in a one-off script.

## The user signs in a browser wallet

1. **Browser:** send the server `await walletProvider.getWalletAddress()` and `await walletProvider.getPublicKey?.()`. In React it comes from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`: load the `sodax-wallet-sdk-react` skill. To choose the Xverse address, call `setAddressPurpose('taproot')` (`bc1p…`) or `setAddressPurpose('segwit')` (`bc1q…`) before connecting.
2. **Server:** call `getQuote`, and once the user accepts it, `createSwap`. Store `order` under an ID, and return the ID and `psbt`.
3. **Browser:** call `signTransaction(psbt, true)` right away and send the result to the server. Do not broadcast it.
4. **Server:** pass its own stored `order` and the result to `toSavedSwap`, save that in the database, then call `sendAndSubmit`. The user can close the page.

## Result

- `status: 'solved'`: done, delete the saved swap. `'failed'`: SODAX sends the BTC back, less a 2,000 sat fee.
- `abandonedAt` is set, `submitTx` keeps failing, or a refund does not arrive: run [`finishSwap`](bitcoin.md#finish-a-swap-yourself) with the saved `txHash`.
- `Too late to send`, or Bitcoin keeps refusing `rawTx`, and no explorer shows the hash: the payment may still arrive if an earlier attempt had an unclear answer. Move all BTC out of the paying address, wait for a block to confirm that, and look up the hash again. Only if it is still not there, delete the saved swap and start again.
- Anything else: run `sendAndSubmit` again with the saved swap, or check the status later.

**Swap to BTC:** the source chain's normal flow in [`swaps-api.md`](../features/swaps-api.md), with `dstChainKey: ChainKeys.BITCOIN_MPC_MAINNET` and `allowPartialFill: false`. The quote already has the 2,000 sat payout fee taken off. After `'solved'`, poll until `result.releaseTxHash` is set: that is the BTC payout.
