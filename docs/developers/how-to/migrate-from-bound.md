---
title: "Migrate from Bound to MPC Bitcoin"
icon: right-left
generatedFrom: packages/sdk/docs/MIGRATE_FROM_BOUND.md
---

For apps that already use Bitcoin through Bound Exchange (`ChainKeys.BITCOIN_MAINNET`), which is deprecated. New to Bitcoin on SODAX? Start with [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration).

## What changes

| | Bound (deprecated) | MPC Bitcoin |
| --- | --- | --- |
| Chain key | `BITCOIN_MAINNET` | `BITCOIN_MPC_MAINNET` |
| Setup | Sign in, then fund a trading wallet | None |
| `dstAddress` when receiving BTC | The trading wallet | The user's own address |
| Time per deposit | Does not wait for Bitcoin | One confirmation, about 10 minutes |
| Tokens | BTC and BUSD | Native BTC only |
| Pays from | Also `3…` addresses | `1…`, `bc1q…`, `bc1p…` |

The wallet connection is the same, and both can run side by side. You can move one feature at a time.

**User funds do not move by themselves.** Keep Bound sign-in in your app until Step 3 is done.

## Step 1: Switch new actions to MPC Bitcoin

Change the chain key, and read the token again because its address is different.

Before:

```ts
const chainKey = ChainKeys.BITCOIN_MAINNET;
const dstAddress = loadRadfiSession(address)?.tradingAddress;
```

After:

```ts
const chainKey = ChainKeys.BITCOIN_MPC_MAINNET;
const dstAddress = address;
const btc = spokeChainConfig[chainKey].supportedTokens.BTC;
```

Then add what MPC Bitcoin needs:

* **A 2-hour deadline** for swaps from BTC, and a pending state while the deposit confirms. Copy the code in [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk).
* **Two calls for a swap to BTC**: send, then submit. See [Swap to Bitcoin](https://docs.sodax.com/bitcoin/swap-with-sdk#swap-to-bitcoin).
* **Resuming instead of retrying** after a failure. See [Resume if it fails](https://docs.sodax.com/developers/how-to/bitcoin-integration#resume-if-it-fails).

Move swaps only when the [swap token list returns BTC](https://docs.sodax.com/developers/how-to/bitcoin-integration#at-a-glance) for `BITCOIN_MPC_MAINNET`.

## Step 2: Remove the Bound steps

From the actions you switched, remove:

* the `useRadfi*` hooks and the sign-in prompt;
* the trading-wallet funding, balance and expired-UTXO checks;
* the `dstAddress` override.

## Step 3: Let users take their funds out

Keep a small "Bound account" screen where users sign in and:

1. **Cancel their open limit orders** from or to `BITCOIN_MAINNET` with [`useCancelLimitOrder`](https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/swaps#cancel-limit-order-/-cancel-intent). They never expire, and only the user can cancel them. `useBackendUserIntents` lists them by hub wallet. For orders from Bitcoin, that is the hub wallet of the **trading** address, from `useGetUserHubWalletAddress`.
2. **Renew expired UTXOs**, if there are any, with [`useRenewUtxos`](https://docs.sodax.com/developers/how-to/bitcoin-bound#renew-expired-utxos).
3. **Close their money-market positions** on `BITCOIN_MAINNET`: repay, then withdraw. These positions do not appear under MPC Bitcoin.
4. **Withdraw their trading-wallet balance**, BUSD included, to their own address with [`useRadfiWithdraw`](https://docs.sodax.com/developers/how-to/bitcoin-bound#withdraw-from-the-trading-wallet).

Do them in this order: repaying spends the trading wallet's UTXOs, and refunds and withdrawn positions can land there.

## Step 4: Remove Bound

When no user has an open Bound limit order, position or trading-wallet balance left, delete that screen and the remaining `BITCOIN_MAINNET` code. Until then, the [Bound guide](https://docs.sodax.com/developers/how-to/bitcoin-bound) covers the old flow.

# Agent Instructions: Querying This Documentation

If you need additional information that is not directly available in this page, you can query the documentation dynamically by asking a question.

Perform an HTTP GET request on the current page URL with the `ask` query parameter:

```
GET https://docs.sodax.com/developers/how-to/migrate-from-bound?ask=<question>
```

The question should be specific, self-contained, and written in natural language.
The response will contain a direct answer to the question and relevant excerpts and sources from the documentation.

Use this mechanism when the answer is not explicitly present in the current page, you need clarification or additional context, or you want to retrieve related documentation sections.
