# Bitcoin migration — v1 Radfi (dapp-kit)

Pair: [`features/bitcoin.md`](../../../integration/knowledge/features/bitcoin.md).

The trading wallet (Bound Exchange, formerly Radfi, `ChainKeys.BITCOIN_MAINNET`) and its hooks no longer exist. Move Bitcoin actions to `ChainKeys.BITCOIN_MPC_MAINNET`, paid from the user's own address.

**Before you upgrade:** funds, open limit orders and money-market positions in the trading wallet do not move by themselves, and the current SDK cannot reach them. Users take them out with a release that still has the trading wallet: [the steps](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATION_V2_TO_V3.md#bitcoin-without-a-trading-wallet).

## What to do with each v1 hook

| v1 code | Now |
| --- | --- |
| `useRadfiSession`, `useRadfiAuth` | Delete. There is no sign-in |
| `useTradingWallet`, `useFundTradingWallet`, `useTradingWalletBalance` | Delete. BTC is paid from the user's own address |
| `useBitcoinBalance(address)` | `useBalances` with the BTC token |
| `useExpiredUtxos`, `useRenewUtxos` | Delete |
| `useRadfiWithdraw` | Delete. BTC arrives at the user's own address |
| `dstAddress` set to the trading wallet | The user's own Bitcoin address |
| A swap from BTC | [`recipes/bitcoin.md`](../../../integration/knowledge/recipes/bitcoin.md) |

## Cross-references

- [`features/bitcoin.md`](../../../integration/knowledge/features/bitcoin.md) — Bitcoin rules, balance and limits.
- [`recipes/bitcoin.md`](../../../integration/knowledge/recipes/bitcoin.md) — complete code.
