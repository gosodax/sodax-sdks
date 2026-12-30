---
title: "SODAX for Bitcoin"
sidebarTitle: "Overview"
icon: bitcoin-sign
generatedFrom: packages/sdk/docs/BITCOIN_INTEGRATION.md
---

Use native BTC in swaps, bridges and the money market. Users pay straight from their own Bitcoin address: no sign-in and no trading wallet.

| You want to | Go to |
| --- | --- |
| Swap BTC and you have a server | [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api): SODAX prepares the payment |
| Swap BTC in a browser app without a server | [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk): the SDK builds the payment, the API finishes the swap |
| Bridge BTC, or use it in the money market | [Bridge or use the money market](#bridge-or-use-the-money-market) |
| Move an app off Bound (`ChainKeys.BITCOIN_MAINNET`, deprecated) | [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound) |

## Do not make users wait on the page

A Bitcoin payment needs one confirmation: about 10 minutes, sometimes an hour. The one-call methods (`swap()`, `bridge()`, `supply()`, `repay()`) and their React hooks wait for it inside your app. If the user closes the page, the wait stops. The BTC is already sent, but a swap or bridge stays unfinished until your app picks it up again.

**Prefer the SODAX API for swaps and bridges.** Submit right after the BTC is sent, and SODAX waits for Bitcoin and finishes the rest.

| From Bitcoin | Use | Can the user close the page? |
| --- | --- | --- |
| Swap | The Swaps API, [from your server](https://docs.sodax.com/bitcoin/swap-with-api) or [from the browser](https://docs.sodax.com/bitcoin/swap-with-sdk) | Yes, once the swap is submitted |
| Bridge | The Bridge API: [hand a bridge to SODAX](#hand-a-bridge-to-sodax) | Yes, once the bridge is accepted |
| Supply, repay | [Send, then settle](#bridge-or-use-the-money-market). The API has no call for these | Only if you saved the ID. Call `settle` when they come back |

## At a glance

| | |
| --- | --- |
| Chain key | `ChainKeys.BITCOIN_MPC_MAINNET`, which is `'bitcoin-mpc'` in the API |
| Token | Native BTC only, amounts in sats |
| Time per deposit | One Bitcoin confirmation: about 10 minutes, sometimes an hour |
| Approval | None from Bitcoin |
| Paying address | `1…`, `bc1q…` (native SegWit) or `bc1p…`. `3…` and P2WSH are refused with `VALIDATION_FAILED` (`context.field: 'srcAddress'`) before any BTC moves |
| Not supported as a source | Staking, concentrated liquidity, leverage yield |
| Bitcoin endpoint | The public `https://blockstream.info/api`, which is rate limited per IP. In production, set your own Esplora endpoint as this chain's [`rpcUrl`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md#per-chain-rpc-and-endpoints-chains) |

Offer BTC swaps only when the token list returns BTC: `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)`. Bridges and the money market do not depend on that list.

## Limits

| | |
| --- | --- |
| Smallest deposit | 546 sat, plus the miner fee |
| Largest bridge, supply or repay | Set by the hub's BTC vault, which all users share |
| Smallest payout to Bitcoin | 2,546 sat before the relay fee, of which 546 sat arrive |
| Relay fee on a payout to Bitcoin | 2,000 sat. A swap quote already includes it; in a bridge, withdraw, borrow or refund it comes off the amount |
| Smallest swap from Bitcoin, after your partner fee | 2,546 sat, because a refund is a payout too |

Check a payout with the SDK instead of copying these numbers:

```ts
import { ChainKeys, getUnmetMpcPayoutMinimum, spokeChainConfig } from '@sodax/sdk';

const btc = spokeChainConfig[ChainKeys.BITCOIN_MPC_MAINNET].supportedTokens.BTC;
const unmet = getUnmetMpcPayoutMinimum({ token: btc, amount });
if (unmet) showError(`Too small to pay out in ${unmet.symbol}`);
```

Below the 2,546 sat limits the SDK refuses with `VALIDATION_FAILED` and `context.reason: 'mpc-payout-below-minimum'`, before anything is signed.

Read that largest amount with [`sodax.bridge.getBridgeableAmount(btc, to)`](https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/bridge#getbridgeableamount), in the `decimals` it returns. `to` is the destination token, or `SodaTokens.sodaBTC` for a supply or repay. Above it the SDK refuses with `INTENT_CREATION_FAILED`, also before anything is signed.

## Connect a wallet

This is for a React app. Start from the [dapp-kit setup](https://github.com/gosodax/sodax-sdks/blob/main/packages/dapp-kit/README.md) and add the `BITCOIN` slot to its wallet config:

```tsx
const walletConfig: SodaxWalletConfig = {
  BITCOIN: {},
  // keep the EVM slot if users also connect a wallet on Base or another EVM chain
};
```

Then connect, and read the address and provider:

```tsx
import { useWalletProvider, useXAccount, useXConnect } from '@sodax/wallet-sdk-react';
import {
  BitcoinHanaXConnector,
  type BitcoinXConnector,
  useBitcoinXConnectors,
  XverseXConnector,
} from '@sodax/wallet-sdk-react/xchains/bitcoin';
import { ChainKeys } from '@sodax/sdk';

const wallets = useBitcoinXConnectors().filter(wallet => wallet.isInstalled);
const { mutateAsync: connect } = useXConnect();

const onPick = async (wallet: BitcoinXConnector) => {
  // These two connect the Ordinals address by default. Ask for the payment address.
  if (wallet instanceof XverseXConnector || wallet instanceof BitcoinHanaXConnector) {
    wallet.setAddressPurpose('segwit');
  }
  await connect(wallet);
};
// Show the list: wallets.map(w => <button key={w.id} onClick={() => onPick(w)}>{w.name}</button>)

const { address } = useXAccount({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET });
const walletProvider = useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET });
```

`address` and `walletProvider` are `undefined` until a wallet is connected. Keep your action button disabled until then. Keep it disabled too when `canPayFrom(ChainKeys.BITCOIN_MPC_MAINNET, address)` from `@sodax/sdk` is `false`, and ask the user to switch address type: a `3…` address can only receive.

## Show the spendable balance

```tsx
import { useBalances } from '@sodax/dapp-kit';
import { ChainKeys, spokeChainConfig } from '@sodax/sdk';

const btc = spokeChainConfig[ChainKeys.BITCOIN_MPC_MAINNET].supportedTokens.BTC;
const { data: balances } = useBalances({
  params: { chainKey: ChainKeys.BITCOIN_MPC_MAINNET, address, tokens: [btc] },
});
const spendable = balances?.[btc.address] ?? 0n;
```

This is the most **one deposit** can spend, miner fee included. If the amount plus the fee is more than this, the SDK refuses before anything is signed.

It can be lower than the wallet's own balance, because it leaves out:

* unconfirmed BTC, including the change from a deposit just made;
* anything beyond the 50 largest UTXOs;
* UTXOs of 1,000 sat or less (10,000 at a `bc1p…` address), which may carry an inscription;
* everything at a `3…` or P2WSH address, which can only receive: it reads `0`.

So label it "Spendable", not "Balance".

**Inscriptions in larger UTXOs are not protected.** Ask users to pay from an address that holds none.

Do not use `useXBalances` as a deposit limit: it counts every UTXO.

For a **Max** button, ask for the amount with the miner fee already taken off. It is `0n` when the address cannot fund a deposit:

```tsx
import { useBitcoinMaxDeposit } from '@sodax/dapp-kit';

const { data: max } = useBitcoinMaxDeposit({ params: { chainKey: ChainKeys.BITCOIN_MPC_MAINNET, address } }); // sats
```

Without React, call `sodax.spoke.bitcoinMpc.getMaxDepositAmount(address)`.

## Rules for swaps from Bitcoin

* **Deadline.** Set it 2 hours ahead. The default 5 minutes passes before the deposit confirms, and one hour can be too short. The SDK refuses a deadline less than an hour ahead, and a deadline of `0n`, which limit orders use, with `VALIDATION_FAILED` (`context.field: 'deadline'`) before any BTC moves.
* **Price.** It can move while the deposit confirms, so allow for that in `minOutputAmount`.
* **No cancel.** Users cannot cancel a swap from Bitcoin.
* **Refund.** If a swap expires, SODAX cancels it and sends the BTC back to the paying address, or to `refundAddress` if you set one. The 2,000 sat relay fee and your partner fee are not returned.

Do not use `sodax.swaps.swap()` from Bitcoin in an app: it waits for Bitcoin in the browser, and stops if the page closes. The two swap pages above hand the swap to SODAX instead.

## Pay for an order the API created

When the Swaps API or the Bridge API builds the payment (`tx.psbt`), these calls sign and send it without a risk of paying twice:

| Call | What it does |
| --- | --- |
| `sodax.spoke.bitcoinMpc.checkPayment({ psbt, srcAddress, amount })` | Throws unless the payment only pays SODAX that amount from that address, with a fair miner fee |
| `sodax.spoke.bitcoinMpc.signPayment({ psbt, srcAddress, amount, walletProvider, deadline, order, store })` | Checks the payment, asks the user to sign and saves it in `store`. Sends nothing |
| `sodax.spoke.bitcoinMpc.resumePayment({ store, submit })` | Sends the saved payment unless Bitcoin has it, then calls `submit(order, txHash)`. Safe to repeat |

`order` is whatever your `submit` needs. `deadline` is the swap's, so that a late payment is not sent; leave it out for a bridge. `store` holds one payment, with `load`, `save` and `clear(txHash)`.

`resumePayment` clears the payment only when nothing was paid and nothing can be: Bitcoin refused it at the first try, it was too late to send, or another transaction spent its coins. In every other case it stays saved, because Bitcoin may still confirm it. Clear it yourself once SODAX has finished with it, or, for a swap, when no block explorer shows it after the deadline.

In React, `useBitcoinPayment({ params: { storageKey, submit } })` from `@sodax/dapp-kit` does all of this over `localStorage`. It returns `payment` (the saved one, also after a reload), `pay`, `resume` and `clear`. The [swap guide](https://docs.sodax.com/bitcoin/swap-with-sdk) has a complete component.

## Bridge or use the money market

Here `sodax` is `useSodaxContext().sodax` in React, or `new Sodax()` in a script. Use `BITCOIN_MPC_MAINNET` as the source or the destination, as on any other chain. For a bridge, `sodax.bridge.getBridgeableTokens` lists the tokens BTC can arrive as. See [BRIDGE.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/BRIDGE.md) and [MONEY_MARKET.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MONEY_MARKET.md).

* **Bridge, supply and repay** send a Bitcoin transaction and pay a miner fee.
* **Withdraw and borrow** from a Bitcoin account only ask for a message signature, with no miner fee.
* **Payouts to Bitcoin** arrive less the [relay fee](#limits).

The one-call methods, such as `supply()` and `bridge()`, wait for Bitcoin and stop if the user closes the page. Use two calls instead: send, then settle. This supplies BTC:

```ts
import { ChainKeys, type IBitcoinWalletProvider, type Sodax, spokeChainConfig } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BTC = spokeChainConfig[BITCOIN].supportedTokens.BTC;

/** Your own storage, such as localStorage or a database row. */
export type ActionStore = {
  load: () => { id?: string } | undefined;
  save: (action: { id?: string }) => void;
  clear: () => void;
};

/** Asks the user to sign, sends the BTC, and saves its ID. */
export async function sendSupply(
  sodax: Sodax,
  walletProvider: IBitcoinWalletProvider,
  amount: bigint, // sats
  store: ActionStore,
) {
  const srcAddress = await walletProvider.getWalletAddress();

  // Check and save with no `await` in between, so that two tabs cannot both pay.
  if (store.load()) throw new Error('Finish the saved supply first');
  store.save({}); // before the wallet opens
  const created = await sodax.moneyMarket.createSupplyIntent<typeof BITCOIN, false>({
    params: { srcChainKey: BITCOIN, srcAddress, token: BTC.address, amount, action: 'supply' },
    walletProvider,
  });

  // An error that carries an ID means the BTC may have been sent. Without one, nothing was sent.
  const id = created.ok ? created.value.tx : created.error.context?.srcTxHash;
  if (id) store.save({ id });
  else store.clear();
  if (!created.ok) throw created.error;
}

/** Waits for Bitcoin and finishes the supply. Safe to repeat: it never sends BTC. */
export async function finishSupply(sodax: Sodax, store: ActionStore) {
  const { id } = store.load() ?? {};
  if (!id) throw new Error('Interrupted while signing. Check the paying address in a block explorer.');

  const settled = await sodax.spoke.settle({
    chainKey: BITCOIN,
    tx: id,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused from Bitcoin
  });
  if (!settled.ok) throw settled.error.cause;
  store.clear();
}
```

Call `sendSupply`, then `finishSupply`, which can take an hour. If the page closes, or either one throws after an ID is saved, call only `finishSupply` again. After `Interrupted while signing`, look up the paying address in a block explorer: if there is a new transaction, save its ID and call `finishSupply`; if not, clear the store and start again.

The other actions start with their own first call: `sodax.bridge.createBridgeIntent`, or `createRepayIntent`, `createWithdrawIntent` and `createBorrowIntent` on `sodax.moneyMarket`. The table below shows where each one keeps its ID on an error, and what to pass to `settle`.

### Hand a bridge to SODAX

Like a swap, a bridge can finish without your app. Save `created.value.relayData` together with the ID, then submit both. This needs a [SODAX API key](https://docs.sodax.com/developers/how-to/api-key-good-practices). Before the user signs, call `sodax.api.bridge.getTokens()`: without a valid key it fails with a `401`, while no BTC has moved.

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

* **Accepted?** SODAX waits for Bitcoin and finishes the bridge, so the user can close the page. Check it with `sodax.api.bridge.getSubmitTxStatus({ txHash: id, srcChainKey })`: `executed` means the funds arrived.
* **Not accepted?** The BTC is already sent, so do not bridge again. Submit again, or keep the page open and call `settle` as shown [below](#resume-if-it-fails). Call `settle` too when the status is `failed` or has an `abandonedAt`, or when `createBridgeIntent` returned an error with an ID, because that error has no `relayData`.

## Resume if it fails

This is for bridges and money market actions **from** `BITCOIN_MPC_MAINNET`. For a swap, call `resume` or `resumePayment` again, or [finish it yourself](https://docs.sodax.com/bitcoin/swap-with-sdk#finish-a-swap-yourself). For another source chain, follow its feature guide.

A failed or timed-out call may already have moved funds. **Do not start the action again.** Take the ID you saved, or read it from `error.context`, and pass it to `settle`:

| Action | ID in `error.context` | `direction` | `dstChainKey` |
| --- | --- | --- | --- |
| Supply, repay | `srcTxHash` | `'inbound'` | Leave out |
| Bridge | `srcTxHash` | `'inbound'` | The original destination |
| Withdraw, borrow | `trackingId` | `'outbound'` | The chain that receives the payout |

```ts
const settled = await sodax.spoke.settle({
  chainKey: ChainKeys.BITCOIN_MPC_MAINNET,
  tx: id,
  direction: 'inbound',
  relayData: { address: '0x', payload: '0x' }, // unused from MPC Bitcoin, in both directions
});
if (!settled.ok) throw settled.error.cause;
```

* **Timed out again?** Repeat the same call with the same ID.
* **Settled but nothing changed, or a bridge never settles?** The hub may have refused the last step, for example because the vault filled up while the deposit confirmed. The BTC is then in the user's hub wallet. Find it and send it back with [`sodax.recovery`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/RECOVERY.md), less the [relay fee](#limits).
* **`withdrawal … failed`?** The relay gave up on that withdraw or borrow, so repeating will not help. Contact SODAX with the ID.
* **No ID in the error?** Nothing was sent, and you can start again. If the app closed before it returned, look up the paying address in a block explorer for a new transaction first. Withdraw and borrow never show one, so check the user's position instead.

## Custom wallet providers

Skip this if you use the built-in connectors. Your own `IBitcoinWalletProvider` must:

* **`signTransaction(psbt, true)`**: accept a Base64 PSBT, sign it without changing or broadcasting it, and return a raw transaction in hex, or a signed PSBT in hex or Base64. The SDK does not broadcast a transaction that differs from what it built.
* **`getPublicKey()`**: for a `bc1p…` address, return its internal public key in hex (32 or 33 bytes).
* **`signBip322Message(text)`**: used by withdraw and borrow. Return Base64: BIP-137 for `1…`, BIP-322 for `bc1p…`, either for `bc1q…`.

A `1…` and a `bc1q…` address of the same key share one hub wallet. A `bc1p…` address has its own. A `1…` address made from an uncompressed key (old wallets) is refused before any BTC moves: it could deposit but never withdraw.
