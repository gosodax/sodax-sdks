# Bitcoin (MPC) — `@sodax/dapp-kit`

Native BTC from the user's own address, with `ChainKeys.BITCOIN_MPC_MAINNET`. No sign-in, no trading wallet and no approval. Two hooks are for Bitcoin only: `useBitcoinPayment` pays for a swap or bridge that SODAX finishes, and `useBitcoinMaxDeposit` fills a **Max** button.

Docs: [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration), [Swap BTC with the API](https://docs.sodax.com/bitcoin/swap-with-api) (a server or another language), [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk). An app that already uses Bound: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Rules

- **Prefer the SODAX API over waiting in the app.** A deposit waits for one Bitcoin confirmation, about 10 minutes and sometimes an hour. `useSwap`, `useBridge`, `useSupply` and `useRepay` wait for it in the browser and stop if the user closes the page, with the BTC already sent. For a swap or a bridge, send the BTC, then submit it to the API: SODAX does the waiting. Supply and repay have no such API, so [send, save, settle](#bridge-and-money-market-from-btc).
- **DO** offer BTC swaps only when `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` lists BTC. It does not today: the Swaps API does not support Bitcoin yet, and the SDK refuses the swap before signing. You can write the code now; tell the user it is not live.
- **DO** give a swap from BTC a 2-hour deadline: `sodax.api.swaps.getDeadline({ offsetSeconds: 7_200 })`. A deposit waits for one Bitcoin confirmation, about 10 minutes and sometimes an hour, so the usual 5 minutes expires first.
- **DO** show the user a quote before they can swap.
- **DO** pay for a swap with `useBitcoinPayment`: it checks the payment, saves it before sending it, and resumes it after a reload. Where the wallet or the SDK signs and sends in one step (a swap from another chain, a bridge, the money market), save that an attempt started before the wallet opens, and save the ID right after.
- **DO** hand a sent swap to SODAX with `sodax.api.swaps.submitTx`. SODAX finishes it, so the user can close the page. Submitting is safe to repeat.
- **DO** hand a sent bridge to SODAX with [`sodax.api.bridge.submitTx`](#hand-a-bridge-to-sodax), and settle it in the app if that is refused.
- **DO** set up a SODAX API key before any BTC is sent, and get the deadline from the API as above: without a valid key that call fails with a 401 before the user signs, not after they have paid. Keep it on your server and point `SodaxProvider` at [your own proxy](https://docs.sodax.com/developers/how-to/api-key-good-practices).
- **DO** set `allowPartialFill: false`. Limit orders and `cancelIntent` are refused from Bitcoin.
- **DO** tell users not to pay from an address that holds inscriptions. The SDK cannot recognise all of them.
- **DO NOT** ask for a second payment after an error or a timeout. For a swap, call `resume`. For other actions, resume with the same ID.
- **DO NOT** subtract the 2,000 sat payout fee from a swap quote: the quote already has it taken off. It does come off a bridge, withdraw, borrow or refund.
- **DO NOT** use `ChainKeys.BITCOIN_MAINNET`, a sign-in or a trading wallet in new code. That is the deprecated Bound path.
- **DO NOT** use `useSwap`, `useBridge`, `useSupply` or `useRepay` from BTC.

## What to use

| Task | Use |
| --- | --- |
| Swap from BTC, and the app has a server (preferred): it builds, sends and submits, the browser only signs | The `sodax-sdk` skill (integration mode), `recipes/bitcoin-swaps-api.md` |
| Swap from BTC in a browser-only app | `useBitcoinPayment`, as in the [recipe](../recipes/bitcoin.md#swap-from-btc) |
| Swap to BTC | The [recipe](../recipes/bitcoin.md#swap-to-btc) |
| A `stopped` swap, or one that keeps failing to submit | The [recipe's](../recipes/bitcoin.md#finish-a-swap-yourself) `finishSwap` |
| Bridge from BTC | Send, save, then [hand it to SODAX](#hand-a-bridge-to-sodax) |
| Supply, repay, withdraw, borrow from BTC | [Send, save, settle](#bridge-and-money-market-from-btc) |
| Balance | `useBalances` |
| **Max** button | `useBitcoinMaxDeposit` |
| Can this address pay? | `canPayFrom(chainKey, address)` |

## Connect a wallet

Add the `BITCOIN: {}` slot to the wallet config, next to the EVM slot if users also connect an EVM wallet. Then:

```tsx
// @ai-snippets-skip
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

`address` and `walletProvider` are `undefined` until a wallet is connected: keep the action button disabled until then, and while `canPayFrom(ChainKeys.BITCOIN_MPC_MAINNET, address)` is `false`.

## Show the spendable balance

```tsx
// @ai-snippets-skip
import { useBalances } from '@sodax/dapp-kit';
import { ChainKeys, spokeChainConfig } from '@sodax/sdk';

const btc = spokeChainConfig[ChainKeys.BITCOIN_MPC_MAINNET].supportedTokens.BTC;
const { data: balances } = useBalances({
  params: { chainKey: ChainKeys.BITCOIN_MPC_MAINNET, address, tokens: [btc] },
});
const spendable = balances?.[btc.address] ?? 0n;
```

This is the most one deposit can spend, miner fee included. It leaves out unconfirmed BTC, UTXOs of 1,000 sat or less (10,000 at a `bc1p…` address) and anything beyond the 50 largest UTXOs, and it is `0n` for a `3…` or P2WSH address, which can only receive. So label it "Spendable", not "Balance". Do not use `useXBalances` as a deposit limit: it counts every UTXO.

For a **Max** button, ask for the amount with the miner fee already taken off. It is `0n` when the address cannot fund a deposit:

```ts
// @ai-snippets-skip
const { data: max } = useBitcoinMaxDeposit({ params: { chainKey: ChainKeys.BITCOIN_MPC_MAINNET, address } }); // sats
```

## Bridge and money market from BTC

`sodax` is `useSodaxContext().sodax`.

| Action | Send with | ID | `direction` | `dstChainKey` |
| --- | --- | --- | --- | --- |
| Bridge | `createBridgeIntent` | `srcTxHash` | `'inbound'` | The original destination |
| Supply, repay | `createSupplyIntent`, `createRepayIntent` | `srcTxHash` | `'inbound'` | Leave out |
| Withdraw, borrow | `createWithdrawIntent`, `createBorrowIntent` | `trackingId` | `'outbound'` | The chain that receives the payout |

On success the ID is `value.tx`. On an error, read the ID in the table from `error.context`: if it is there, funds may have moved, so continue with it. If it is not, nothing was sent. Then settle, and repeat only this call after a failure:

```ts
// @ai-snippets-skip
const settled = await sodax.spoke.settle({
  chainKey: ChainKeys.BITCOIN_MPC_MAINNET,
  tx: id,
  direction: 'inbound', // see the table; add dstChainKey where it says so
  relayData: { address: '0x', payload: '0x' }, // unused from MPC Bitcoin
});
if (!settled.ok) throw settled.error.cause;
```

If it settled but nothing changed, or a bridge never settles, the hub may have refused the last step, for example because the vault filled up while the deposit confirmed. The BTC is then in the user's hub wallet: find it and send it back with `useHubAssetBalances` and `useWithdrawHubAsset`, less the 2,000 sat fee.

`mpc-relay: withdrawal … failed` is final, so repeating does not help: contact SODAX with the ID. Check the money market's tokens with `sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)`. Staking, concentrated liquidity and leverage yield do not support MPC Bitcoin as a source yet.

Payouts **to** Bitcoin use the ordinary hooks with `BITCOIN_MPC_MAINNET` as the destination.

### Hand a bridge to SODAX

A bridge can finish without the app. Save `value.relayData` together with the ID, then submit both. It needs the SODAX API key, so call `sodax.api.bridge.getTokens()` before the user signs: without a valid key it fails with a 401, while no BTC has moved:

```ts
// @ai-snippets-skip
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
| Largest bridge, supply or repay | Set by the hub's BTC vault, which all users share. Read it with `useGetBridgeableAmount({ params: { from: btc, to } })`, in the `decimals` it returns. `to` is the destination token, or `SodaTokens.sodaBTC` for a supply or repay. The SDK refuses more before signing |
| Smallest payout to Bitcoin | 2,546 sat before the 2,000 sat relay fee |
| Smallest swap from Bitcoin, after the partner fee | 2,546 sat, because a refund is a payout too |
| Can pay from | `1…`, `bc1q…` (native SegWit), `bc1p…`. `3…` and P2WSH are refused with `VALIDATION_FAILED`, `field: 'srcAddress'` |

Pre-check a payout with `getUnmetMpcPayoutMinimum({ token, amount })`. A smaller one is refused with `VALIDATION_FAILED` and `context.reason: 'mpc-payout-below-minimum'`.

## Apps that already use Bound

The `useRadfi*`, `useTradingWallet*`, `useFundTradingWallet`, `useExpiredUtxos` and `useRenewUtxos` hooks belong to Bound (`ChainKeys.BITCOIN_MAINNET`), which is deprecated. Do not build on them. Switch new actions to MPC Bitcoin, and keep the Bound screen only until users have taken their funds out: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound).

## Cross-references

- [`../recipes/bitcoin.md`](../recipes/bitcoin.md) — complete code.
- [`features/bitcoin.md`](../../../migration-v1-to-v2/knowledge/features/bitcoin.md) — moving a v1 Radfi app to MPC Bitcoin.
