# Bitcoin migration — v1 Radfi to MPC Bitcoin (dapp-kit)

Pair: [`features/bitcoin.md`](../../../integration/knowledge/features/bitcoin.md).

**Do not port the v1 Radfi flow to its v2 hooks.** Bound Exchange (formerly Radfi, `ChainKeys.BITCOIN_MAINNET`) is deprecated. Move Bitcoin actions straight to MPC Bitcoin, `ChainKeys.BITCOIN_MPC_MAINNET`.

**Before you delete anything:** funds, open limit orders and money-market positions in Bound do not move by themselves, and positions opened through Bound do not show up under MPC Bitcoin. If any user still has some, keep the exit screen below until they are out.

## What to do with each v1 hook

| v1 code | In v2 |
| --- | --- |
| `useRadfiSession`, `useRadfiAuth` | Delete. MPC Bitcoin has no sign-in |
| `useTradingWallet`, `useFundTradingWallet`, `useTradingWalletBalance` | Delete. BTC is paid from the user's own address |
| `useBitcoinBalance(address)` | `useBalances` with the MPC Bitcoin token |
| `useExpiredUtxos`, `useRenewUtxos` | Delete |
| `useRadfiWithdraw` | Delete. BTC arrives at the user's own address |
| `dstAddress` set to the trading wallet | The user's own Bitcoin address |
| A swap from BTC | [`recipes/bitcoin.md`](../../../integration/knowledge/recipes/bitcoin.md) |

## If users still have funds in Bound

Keep a small screen where users sign in and, in this order:

1. cancel their open limit orders from or to `BITCOIN_MAINNET` with `useCancelLimitOrder`. They never expire, and only the user can cancel them. `useBackendUserIntents` lists them by hub wallet: for orders from Bitcoin, the one `useGetUserHubWalletAddress` returns for the **trading** address;
2. renew expired UTXOs, if there are any, because repaying spends them;
3. repay and withdraw their money-market positions on `BITCOIN_MAINNET`;
4. withdraw the trading-wallet balance to their own address.

Details: [Migrate from Bound](https://docs.sodax.com/developers/how-to/migrate-from-bound). Only that screen needs the v2 shapes:

```ts
// @ai-snippets-skip
const { isAuthed, tradingAddress, login } = useRadfiSession(walletProvider); // unchanged

const { data: balance } = useTradingWalletBalance({ params: { walletProvider, tradingAddress } });
const { data: expired } = useExpiredUtxos({ params: { walletProvider, tradingAddress } });

const { mutateAsyncSafe: renew } = useRenewUtxos();
await renew({ txIdVouts, walletProvider });

const { mutateAsyncSafe: withdraw } = useRadfiWithdraw();
await withdraw({ amount: '10000', tokenId: '0:0', withdrawTo, walletProvider });
```

`walletProvider` comes from `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MAINNET })`. Cross-cutting changes: [`../breaking-changes/hook-signatures.md`](../breaking-changes/hook-signatures.md), [`../breaking-changes/result-handling.md`](../breaking-changes/result-handling.md).

## Cross-references

- [`features/bitcoin.md`](../../../integration/knowledge/features/bitcoin.md) — MPC Bitcoin rules, balance and limits.
- [`recipes/bitcoin.md`](../../../integration/knowledge/recipes/bitcoin.md) — complete code.
