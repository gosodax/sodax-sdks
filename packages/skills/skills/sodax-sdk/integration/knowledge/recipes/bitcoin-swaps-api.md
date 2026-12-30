# Swap from BTC with the Swaps API

For a server or script with a SODAX API key: it builds the swap with `sodax.api.swaps`, and a private key or the user's browser wallet signs. For a browser app that does everything with the SDK, or for a bridge or the money market, use [`bitcoin-mpc.md`](bitcoin-mpc.md), which also lists the limits. Docs: [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api).

## Rules

- The Swaps API does not support Bitcoin yet: offer BTC only when `getTokensByChain('bitcoin-mpc')` returns it.
- **Save the signed payment before sending it.** After any error, call `sendAndSubmit` again: it sends that same payment. Never create a second swap while one is saved.
- A 2-hour deadline, never `'0'`: a deposit can take an hour to confirm. Always `allowPartialFill: false`.
- Pass `srcPublicKey`: a `bc1p…` address needs it, and it is harmless for the others.
- Show the user the quote before they sign. Tell them not to pay from an address that holds inscriptions.

## Which package

`sodax.api.swaps` is the `@sodax/swaps-api` client inside `@sodax/sdk`: same methods, returning `Result<T>`. If the app already uses `@sodax/swaps-api`, keep it: call `new SwapsApi({ baseUrl: 'https://api.sodax.com/v1', apiKey })` and drop `unwrap`, because its methods throw. Either way, `readSignedBitcoinTx` and `sodax.spoke.bitcoinMpc` come from `@sodax/sdk`.

## Code

On the server, as `swap-btc.ts`:

<!-- example: bitcoin-api-swap/swap-btc.ts#create -->
```ts
import { ChainKeys, type Result, Sodax } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;
const sodax = new Sodax({ apiKey: process.env.SODAX_API_KEY });
const { swaps } = sodax.api;

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function findToken(chainKey: string, symbol: string) {
  const token = unwrap(await swaps.getTokensByChain(chainKey)).find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} on ${chainKey} is not in the swap list`);
  return token.address;
}

type SwapInput = {
  from: string; // the Bitcoin address that pays
  publicKey?: string; // its public key, required for bc1p…
  recipient: string; // the address on Base that receives the USDC
  sats: number;
};

export async function createSwap({ from, publicKey, recipient, sats }: SwapInput) {
  const btc = await findToken(BITCOIN, 'BTC');
  const usdc = await findToken(BASE, 'USDC');

  const { quotedAmount } = unwrap(
    await swaps.getQuote({
      tokenSrc: btc,
      tokenSrcChainKey: BITCOIN,
      tokenDst: usdc,
      tokenDstChainKey: BASE,
      amount: String(sats),
      quoteType: 'exact_input',
    }),
  );
  const { deadline } = unwrap(await swaps.getDeadline({ offsetSeconds: 7_200 })); // 2 hours

  const { tx, intent, relayData } = unwrap(
    await swaps.createIntent({
      srcChainKey: BITCOIN,
      srcAddress: from,
      srcPublicKey: publicKey,
      inputToken: btc,
      inputAmount: String(sats),
      dstChainKey: BASE,
      dstAddress: recipient,
      outputToken: usdc,
      minOutputAmount: String((BigInt(quotedAmount) * 98n) / 100n), // 2% slippage
      deadline,
      allowPartialFill: false, // required for Bitcoin
    }),
  );
  if (!('psbt' in tx) || typeof tx.psbt !== 'string') throw new Error('The API returned no Bitcoin payment');
  sodax.spoke.bitcoinMpc.checkPayment({ psbt: tx.psbt, srcAddress: from, amount: BigInt(sats) }); // throws if it is wrong

  const order = { srcChainKey: BITCOIN, walletAddress: from, intent, relayData: relayData.payload };
  return { psbt: tx.psbt, quotedAmount, order };
}
```

<!-- example: bitcoin-api-swap/swap-btc.ts#send -->
```ts
import { type BitcoinPaymentStore, readSignedBitcoinTx, type SavedBitcoinPayment } from '@sodax/sdk';

type CreatedSwap = Pick<Awaited<ReturnType<typeof createSwap>>, 'psbt' | 'order'>;
export type SavedSwap = SavedBitcoinPayment<CreatedSwap['order']>;

/** What to save: the signed payment, and what SODAX needs to finish the swap. Safe for JSON. */
export function toSavedSwap({ psbt, order }: CreatedSwap, signed: string): SavedSwap {
  const { txHash, rawTx } = readSignedBitcoinTx(signed, psbt); // throws if the wallet changed the payment
  return { txHash, rawTx, order, deadline: Number(order.intent.deadline) };
}

/** Sends the BTC unless Bitcoin has it, then hands the swap to SODAX. Safe to repeat. */
export async function sendAndSubmit(store: BitcoinPaymentStore<CreatedSwap['order']>) {
  return unwrap(
    await sodax.spoke.bitcoinMpc.resumePayment({
      store,
      submit: async (order, txHash) => {
        const { success, data } = unwrap(await swaps.submitTx({ ...order, txHash }));
        if (!success) throw new Error(data.message);
      },
    }),
  );
}
```

<!-- example: bitcoin-api-swap/swap-btc.ts#status -->
```ts
export async function getSwapState(txHash: string) {
  const { success, data } = unwrap(await swaps.getSubmitTxStatus({ txHash, srcChainKey: BITCOIN }));
  if (!success) return 'pending';
  if (data.status === 'solved' || data.status === 'failed') return data.status;
  return data.abandonedAt ? 'stopped' : 'pending';
}
```

Then run the steps in order. With a private key, all of it runs on your server:

<!-- example: bitcoin-api-swap/wallet.ts#wallet -->
```ts
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';

const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: '0x…', // 64 hex characters, not WIF
  network: 'MAINNET',
  addressType: 'P2WPKH', // pays from bc1q…; use 'P2TR' for bc1p…
});
```

<!-- example: bitcoin-api-swap/flow.ts#flow -->
```ts
const { psbt, quotedAmount, order } = await createSwap({
  from: await walletProvider.getWalletAddress(),
  publicKey: await walletProvider.getPublicKey?.(),
  recipient,
  sats: 100_000,
});
console.log(`About ${Number(quotedAmount) / 1e6} USDC`);

const signed = await walletProvider.signTransaction(psbt, true);

await store.save(toSavedSwap({ psbt, order }, signed));
const { txHash } = await sendAndSubmit(store);
```

Write `store` with the storage the app already has, one per swap: `load`, `save` and `clear` read, write and delete one row. Use a file only in a one-off script. Then call `getSwapState(txHash)` about every 30 seconds, until it is no longer `pending`.

## The user signs in a browser wallet

1. **Browser:** send the server `await walletProvider.getWalletAddress()` and `await walletProvider.getPublicKey?.()`. In React it comes from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`: load the `sodax-wallet-sdk-react` skill. To choose the Xverse address, call `setAddressPurpose('taproot')` (`bc1p…`) or `setAddressPurpose('segwit')` (`bc1q…`) before connecting.
2. **Server:** call `createSwap`. Store `order` and `psbt` under an ID, and return the ID, `psbt` and `quotedAmount`. Show the user the quote before they sign.
3. **Browser:** once the user accepts the quote, call `signTransaction(psbt, true)` and send the result to the server. Do not broadcast it.
4. **Server:** pass its own stored `{ psbt, order }` and the result to `toSavedSwap`, save that in the database, then call `sendAndSubmit`. The user can close the page.

## Result

- `solved`: done, delete the saved swap.
- `failed`: keep the saved swap. SODAX sends the BTC back after the 2-hour deadline, less a 2,000 sat fee. Delete it once the BTC is back.
- `stopped`: call `sendAndSubmit` again. If it stops again, `submitTx` keeps failing, or a refund has not arrived an hour after the deadline, run [`finishSwap`](bitcoin-mpc.md#finish-a-swap-yourself) with the saved `txHash`.
- `Too late to send` or `Another transaction spent`: nothing was paid, and the saved swap was cleared. Start again.
- `sendAndSubmit` keeps failing, and after the deadline no block explorer shows the hash: nothing was paid. Delete the saved swap and start again.
- Anything else: run `sendAndSubmit` again, or check the status later.

**Swap to BTC:** the source chain's normal flow in [`swaps-api.md`](../features/swaps-api.md), with `dstChainKey: ChainKeys.BITCOIN_MPC_MAINNET` and `allowPartialFill: false`. The quote already has the 2,000 sat payout fee taken off. After `'solved'`, poll until `result.releaseTxHash` is set: that is the BTC payout.
