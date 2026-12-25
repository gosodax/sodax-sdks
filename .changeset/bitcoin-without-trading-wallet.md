---
"@sodax/types": major
"@sodax/swaps-api": major
"@sodax/bridge-api": major
"@sodax/sdk": major
"@sodax/dapp-kit": major
"@sodax/wallet-sdk-core": major
"@sodax/wallet-sdk-react": major
---

Bitcoin works like every other chain: users pay native BTC from their own address, and payouts go straight to it. There is no trading wallet, no sign-in and no session.

- The chain key is `ChainKeys.BITCOIN_MPC_MAINNET` (`'bitcoin-mpc'`). `ChainKeys.BITCOIN_MAINNET`, BUSD on Bitcoin, the Bound Exchange (Radfi) client, its hooks and the `bound` extras are removed.
- **Users must take their funds out of Bound with v2 before an app upgrades.** v3 cannot reach them.
- `readSignedBitcoinTx` reads what a wallet returned for a signed PSBT, so an app can save the transaction before it is broadcast.

A raw money-market supply or repay takes `extras.srcPublicKey`, as swaps and bridges do, for a sender whose address does not reveal its public key: Stacks, and Bitcoin `bc1p…`.

Steps and every removed export: "Bitcoin without a trading wallet" in the v2 to v3 migration guide.
