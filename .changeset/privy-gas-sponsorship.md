---
"@sodax/wallet-sdk-react": minor
"@sodax/types": minor
"@sodax/wallet-sdk-core": patch
"@sodax/dapp-kit": minor
"@sodax/sdk": minor
---

Add `sponsorGas` to `privy()`: the chains where the app pays gas for the Privy wallet's sends. `true` covers every chain in `PRIVY_SPONSORABLE_CHAIN_KEYS`. On sponsored chains swap and bridge send approve and deposit separately. Errors reach the app in the `cause` chain as `PrivySponsoredTransactionError` or `IndeterminateOutcomeError`; `@sodax/wallet-sdk-react/privy` now exports `PrivySponsoredTransactionError` and `PRIVY_SPONSORABLE_CHAIN_KEYS`. `types`: new `findIndeterminateOutcomeError(error)` finds an unknown send outcome in an error's `cause` chain; `@sodax/sdk` and `@sodax/dapp-kit` export it too. `wallet-sdk-core`: a send's unknown outcome reaches the SDK as `IndeterminateOutcomeError` even when viem wraps it. `dapp-kit`: mutation retries are refused when the error's `cause` chain holds an unknown outcome, and `useDetailedStatus` and `useLeverageYieldDetailedStatus` take an optional `dstTxHash`, which `useSwapLifecycle` passes, so the status stays the user's own when several users share a source transaction. `sdk`: when several users' deposits share one source transaction on an EVM spoke, swap, bridge and leverage yield return the caller's own result, and `relayTxAndWaitPacket` and `spoke.settle` match the packet to the deposit data they are given, so a wrong `data.payload` now ends in `RELAY_TIMEOUT`; `swaps.getDetailedStatus` and `leverageYield.getDetailedStatus` take the same optional `dstTxHash`.
