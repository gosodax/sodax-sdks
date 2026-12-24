---
title: "Bitcoin Integration"
icon: bitcoin-sign
generatedFrom: packages/sdk/docs/BITCOIN_INTEGRATION.md
---

Use native BTC in swaps, bridges and the money market. Users pay straight from their own Bitcoin address: no sign-in and no trading wallet.

**First time?** Do the [Bitcoin quickstart](https://docs.sodax.com/bitcoin/quickstart): a complete swap from BTC, from install to filled. This guide covers everything else.

> **Already using Bound (`ChainKeys.BITCOIN_MAINNET`)?** That path is deprecated. See [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## At a glance

| | |
| --- | --- |
| Chain key | `ChainKeys.BITCOIN_MPC_MAINNET` |
| Token | Native BTC only, amounts in sats |
| Time per deposit | One Bitcoin confirmation: about 10 minutes, sometimes an hour |
| Approval | None from Bitcoin |
| Works with | Bridges, money market, and swaps once they are live (see below) |
| Not supported as a source yet | Staking, concentrated liquidity, leverage yield |

**Three rules that protect funds:**

1. **Never send a deposit twice.** If a call fails after the BTC was sent, [resume it](#resume-if-it-fails).
2. **Give swaps from Bitcoin a deadline in hours.** The default 5 minutes passes before the deposit confirms.
3. **Keep inscriptions out of the paying address.** The SDK [cannot recognise all of them](#show-the-spendable-balance) and may spend them.

> **Are swaps live?** Offer BTC only if `getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` returns it. Until then the SDK refuses the swap before anything is signed.

## Connect a wallet

Start from the [dapp-kit setup](https://github.com/gosodax/sodax-sdks/blob/main/packages/dapp-kit/README.md) and add the `BITCOIN` slot to its wallet config:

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

* `address` and `walletProvider` are `undefined` until a wallet is connected. Keep your action button disabled until then.
* Users can pay from `1…`, `bc1q…` (native SegWit) and `bc1p…` addresses. `3…` and P2WSH are refused before any BTC moves: ask the user to switch address type.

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
* UTXOs of 1,000 sat or less (10,000 at a `bc1p…` address), which may carry an inscription.

**Inscriptions in larger UTXOs are not protected.** Ask users to pay from an address that holds none.

Do not use `useXBalances` as a deposit limit: it counts every UTXO.

## Swap from Bitcoin

In the rest of this guide, `sodax` is `useSodaxContext().sodax` in React, or `new Sodax()` in a script.

Use the code in the [quickstart](https://docs.sodax.com/bitcoin/quickstart). It saves the transaction hash as soon as the BTC is sent, so a closed tab or a timeout never leads to a second payment.

`swap()` also works, but it waits for the Bitcoin confirmation and returns the hash only at the end.

* **Deadline.** Limit orders and a deadline of `0n` are refused.
* **Price.** It can move while the deposit confirms, so allow for that in `minOutputAmount`.
* **No cancel button.** Users cannot cancel a swap from Bitcoin. If it expires, [refund it](#refund-an-expired-swap).

## Swap to Bitcoin

Two steps: send the tokens, then finish the swap. Save the transaction hash in between, so a closed tab or a timeout never leads to a second payment. `swapWithApproval()` also works, but it returns the hash only at the end.

`minOutputAmount` comes from a [quote](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/SWAPS.md#request-a-quote), less your slippage. The quote already has the payout fee taken off, so do not subtract it again.

**1. Send.** This example pays with USDC on Base:

```ts
import { ChainKeys, type CreateIntentParams, type IEvmWalletProvider } from '@sodax/sdk';

/** Sends the USDC and returns the transaction hash. */
async function sendUsdcForBtc(walletProvider: IEvmWalletProvider, bitcoinAddress: string, minOutputAmount: bigint) {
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

**Save the hash and the Bitcoin address right away.** While a swap is saved, do not send another one: go to step 2. If the tab closed while the wallet was open, check the wallet's history before sending again.

**2. Finish.** Call `finishSwapToBtc` with the saved values, also after a reload. It tells the solver to fill the swap, and returns the Bitcoin transaction. If it throws or returns `'pending'`, call it again:

```ts
import { ChainKeys, encodeRecipient, isFillEvent, summarizeSwapStatus } from '@sodax/sdk';

const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

/** 'pending', 'failed', or the Bitcoin transaction once the swap is filled. */
async function readBtcPayout(srcTxHash: string, bitcoinAddress: string) {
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

async function finishSwapToBtc(srcTxHash: string, bitcoinAddress: string) {
  const known = await readBtcPayout(srcTxHash, bitcoinAddress);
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
    const result = await readBtcPayout(srcTxHash, bitcoinAddress);
    if (result !== 'pending') return result;
    await new Promise(resolve => setTimeout(resolve, 15_000));
  }
  return 'pending';
}
```

A result of `'failed'` means the swap expired or was cancelled. No BTC is paid, and the USDC goes back to the address that paid it.

## Refund an expired swap

Only for swaps **from** Bitcoin, once the quickstart's `swapBtcToUsdc` has returned `'failed'`. After the deadline, SODAX cancels the swap, but the BTC goes back only when your app asks for it. The relay fee comes off the refund.

```ts
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';

const isCancelEvent = (event: unknown): event is { txHash: string } =>
  typeof event === 'object' &&
  event !== null &&
  'eventType' in event &&
  event.eventType === 'intent-cancelled' &&
  'txHash' in event &&
  typeof event.txHash === 'string';

/** Returns the refund's Bitcoin transaction, or undefined if the swap is not cancelled yet. */
async function refundBtc(srcTxHash: string) {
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

It is safe to repeat: the refund is paid once.

## Bridge or use the money market

Use `BITCOIN_MPC_MAINNET` as the source or the destination, as on any other chain. For a bridge, `sodax.bridge.getBridgeableTokens` lists the tokens BTC can arrive as. See [BRIDGE.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/BRIDGE.md) and [MONEY_MARKET.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MONEY_MARKET.md).

* **Bridge, supply and repay** send a Bitcoin transaction and pay a miner fee.
* **Withdraw and borrow** from a Bitcoin account only ask for a message signature, with no miner fee.
* **Payouts to Bitcoin** arrive less the [relay fee](#limits).

These calls also wait for Bitcoin. To keep the ID if the user closes the tab, send and settle in two calls:

```ts
const created = await sodax.moneyMarket.createSupplyIntent<typeof ChainKeys.BITCOIN_MPC_MAINNET, false>({
  params, // the same as for supply()
  walletProvider,
});
const id = created.ok ? created.value.tx : created.error.context?.srcTxHash;
// Save id, then pass it to settle as shown below.
```

`createBridgeIntent` and `createRepayIntent` work the same way. So do `createWithdrawIntent` and `createBorrowIntent`, but on an error their ID is `context.trackingId`, not `srcTxHash`.

As in the quickstart, also save that an action has started before the wallet opens. If the app closes while signing, you then know to check before sending again.

## Resume if it fails

This is for actions **from** `BITCOIN_MPC_MAINNET`. For another source chain, follow its feature guide.

A failed or timed-out call may already have moved funds. **Do not start the action again.** Take the ID you saved, or read it from `error.context`, and pass it to `settle`:

| Action | ID in `error.context` | `direction` | `dstChainKey` |
| --- | --- | --- | --- |
| Swap, supply, repay | `srcTxHash` | `'inbound'` | Leave out |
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

* **A swap** also has to reach the solver after this. The [quickstart](https://docs.sodax.com/bitcoin/quickstart) does both.
* **Timed out again?** Repeat the same call with the same ID.
* **`withdrawal … failed`?** The relay gave up on that withdraw or borrow, so repeating will not help. Contact SODAX with the ID.
* **No ID in the error?** Nothing was sent, and you can start again. If the app closed before it returned, check the wallet for a new transaction first. Withdraw and borrow never show one, so check the user's position instead.

## Limits

| | |
| --- | --- |
| Smallest deposit | 546 sat, plus the miner fee |
| Smallest payout to Bitcoin | 2,546 sat before the relay fee, of which 546 sat arrive |
| Relay fee on a payout to Bitcoin | 2,000 sat. A swap quote already includes it; in a bridge, withdraw, borrow or refund it comes off the amount |
| Smallest swap from Bitcoin, after your partner fee | 2,546 sat, because a refund is a payout too |

Check a payout with the SDK instead of copying these numbers:

```ts
import { getUnmetMpcPayoutMinimum } from '@sodax/sdk';

const unmet = getUnmetMpcPayoutMinimum({ token: btc, amount });
if (unmet) showError(`Too small to pay out in ${unmet.symbol}`);
```

Below the 2,546 sat limits the SDK refuses with `VALIDATION_FAILED` and `context.reason: 'mpc-payout-below-minimum'`, before anything is signed.

## Custom wallet providers

Skip this if you use the built-in connectors. Your own `IBitcoinWalletProvider` must:

* **`signTransaction(psbt, true)`**: accept a Base64 PSBT, sign it without changing or broadcasting it, and return a raw transaction in hex, or a signed PSBT in hex or Base64. The SDK does not broadcast a transaction that differs from what it built.
* **`getPublicKey()`**: for a `bc1p…` address, return its internal public key in hex (32 or 33 bytes).
* **`signBip322Message(text)`**: used by withdraw and borrow. Return Base64: BIP-137 for `1…`, BIP-322 for `bc1p…`, either for `bc1q…`.

A `1…` and a `bc1q…` address of the same key share one hub wallet. A `bc1p…` address has its own.

# Agent Instructions: Querying This Documentation

If you need additional information that is not directly available in this page, you can query the documentation dynamically by asking a question.

Perform an HTTP GET request on the current page URL with the `ask` query parameter:

```
GET https://docs.sodax.com/developers/how-to/bitcoin-integration?ask=<question>
```

The question should be specific, self-contained, and written in natural language.
The response will contain a direct answer to the question and relevant excerpts and sources from the documentation.

Use this mechanism when the answer is not explicitly present in the current page, you need clarification or additional context, or you want to retrieve related documentation sections.
